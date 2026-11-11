import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { RecurringWorkOutbox } from '../../entities/recurring-work-outbox.entity';
import { WorkIntent } from '../../recurring-work.types';
import { RecurringLeaseLostError, RECURRING_WORK_LEASE_SECONDS, RECURRING_WORK_MAX_ATTEMPTS } from './recurring-work-policy';

function workRow(row:Record<string,unknown>):RecurringWorkOutbox {
  return Object.assign(new RecurringWorkOutbox(),Object.fromEntries(Object.entries(row).map(([key,value])=>[key.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),value])));
}
@Injectable()
export class RecurringWorkOutboxService {
  constructor(private readonly db:DataSource) {}
  async persist(manager:EntityManager,input:WorkIntent):Promise<string> {
    const rows=await manager.query(`INSERT INTO recurring_work_outbox
      (operation_key,kind,template_id,template_version,authorization_version,enrollment_id,occurrence_id,dates,due_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)
      ON CONFLICT(operation_key) DO UPDATE SET operation_key=EXCLUDED.operation_key
      WHERE recurring_work_outbox.kind=EXCLUDED.kind AND recurring_work_outbox.template_id=EXCLUDED.template_id
        AND recurring_work_outbox.template_version=EXCLUDED.template_version
        AND recurring_work_outbox.authorization_version=EXCLUDED.authorization_version
        AND recurring_work_outbox.enrollment_id IS NOT DISTINCT FROM EXCLUDED.enrollment_id
        AND recurring_work_outbox.occurrence_id IS NOT DISTINCT FROM EXCLUDED.occurrence_id
        AND recurring_work_outbox.dates=EXCLUDED.dates AND recurring_work_outbox.due_at=EXCLUDED.due_at RETURNING id`,
      [input.operationKey,input.kind,input.templateId,input.templateVersion,input.authorizationVersion,input.enrollmentId??null,input.occurrenceId??null,
        JSON.stringify(input.dates??[]),input.dueAt]);
    if(!rows.length) throw new ConflictException('Mã công việc đã dùng cho nội dung khác.');
    return rows[0].id;
  }
  async read(id:string,manager:EntityManager=this.db.manager):Promise<RecurringWorkOutbox|null> {
    const [row]=await manager.query('SELECT * FROM recurring_work_outbox WHERE id=$1',[id]);
    return row?workRow(row):null;
  }
  async claim(id:string):Promise<{work:RecurringWorkOutbox;leaseToken:string}|null> {
    const leaseToken=randomUUID();
    const rows=await this.db.query(`WITH exhausted AS (
      UPDATE recurring_work_outbox SET state='FAILED',lease_token=NULL,lease_until=NULL,last_error_code='ATTEMPTS_EXHAUSTED',updated_at=clock_timestamp()
      WHERE id=$1 AND attempts>=$4 AND due_at<=clock_timestamp() AND
        ((state='PENDING' AND retry_at<=clock_timestamp()) OR (state='RUNNING' AND lease_until<=clock_timestamp())) RETURNING id
    ), claimed AS (
      UPDATE recurring_work_outbox SET state='RUNNING',lease_token=$2,lease_until=clock_timestamp()+make_interval(secs=>$3),
        attempts=attempts+1,updated_at=clock_timestamp()
      WHERE id=$1 AND attempts<$4 AND due_at<=clock_timestamp() AND
        ((state='PENDING' AND retry_at<=clock_timestamp()) OR (state='RUNNING' AND lease_until<=clock_timestamp())) RETURNING *
    ) SELECT * FROM claimed`,[id,leaseToken,RECURRING_WORK_LEASE_SECONDS,RECURRING_WORK_MAX_ATTEMPTS]);
    return rows.length?{work:workRow(rows[0]),leaseToken}:null;
  }
  async renew(id:string,leaseToken:string):Promise<boolean> {
    const rows=await this.db.query(`WITH renewed AS (UPDATE recurring_work_outbox
      SET lease_until=clock_timestamp()+make_interval(secs=>$3),updated_at=clock_timestamp()
      WHERE id=$1 AND state='RUNNING' AND lease_token=$2 AND lease_until>clock_timestamp() RETURNING id) SELECT * FROM renewed`,
      [id,leaseToken,RECURRING_WORK_LEASE_SECONDS]);
    return rows.length===1;
  }
  complete(manager:EntityManager,id:string,leaseToken:string,result:object):Promise<void> {return this.finish(manager,id,leaseToken,'DONE',result);}
  async finish(manager:EntityManager,id:string,leaseToken:string,state:'DONE'|'BLOCKED'|'OBSOLETE',result:object):Promise<void> {
    const rows=await manager.query(`WITH completed AS (UPDATE recurring_work_outbox SET state=$3,result=$4::jsonb,
      lease_token=NULL,lease_until=NULL,last_error_code=NULL,updated_at=clock_timestamp()
      WHERE id=$1 AND state='RUNNING' AND lease_token=$2 AND lease_until>clock_timestamp() RETURNING id) SELECT * FROM completed`,
      [id,leaseToken,state,JSON.stringify(result)]);
    if(rows.length!==1) throw new RecurringLeaseLostError();
  }
  async fail(id:string,leaseToken:string,code='EXECUTION_FAILED'):Promise<void> {
    const safeCode=['EXECUTION_FAILED','DATABASE_UNAVAILABLE','QUEUE_UNAVAILABLE'].includes(code)?code:'EXECUTION_FAILED';
    await this.db.query(`WITH failed AS (UPDATE recurring_work_outbox SET
      state=CASE WHEN attempts>=$4 THEN 'FAILED' ELSE 'PENDING' END,lease_token=NULL,lease_until=NULL,
      retry_at=clock_timestamp()+least(60,2*power(2,least(attempts-1,5)))*interval '1 second',
      dispatched_at=NULL,last_error_code=$3,updated_at=clock_timestamp()
      WHERE id=$1 AND state='RUNNING' AND lease_token=$2 AND lease_until>clock_timestamp() RETURNING id) SELECT * FROM failed`,
      [id,leaseToken,safeCode,RECURRING_WORK_MAX_ATTEMPTS]);
  }
}
