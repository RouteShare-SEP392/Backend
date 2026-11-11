import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { DataSource } from 'typeorm';
import type { Queue } from 'bullmq';
import { RECURRING_PUBLICATION_QUEUE } from '../../queues/recurring-publication.queue';
import { RECURRING_ENROLLMENT_QUEUE } from '../../../bookings/queues/recurring-enrollment.queue';
import { RecurringWorkKind } from '../../recurring-work.types';
import { RECURRING_WORK_SCAN_MS } from './recurring-work-policy';

@Injectable()
export class RecurringWorkDispatcherService implements OnModuleInit,OnModuleDestroy {
  private readonly logger=new Logger(RecurringWorkDispatcherService.name);
  private timer?:NodeJS.Timeout;
  private scanning=false;
  constructor(private readonly db:DataSource,@InjectQueue(RECURRING_PUBLICATION_QUEUE) private readonly publication:Queue,
    @InjectQueue(RECURRING_ENROLLMENT_QUEUE) private readonly enrollment:Queue) {}
  onModuleInit():void {
    void this.recover();
    this.timer=setInterval(()=>void this.recover(),RECURRING_WORK_SCAN_MS);this.timer.unref();
  }
  onModuleDestroy():void {if(this.timer) clearInterval(this.timer);}
  async enqueue(ids:string[]):Promise<void> {if(ids.length) await this.dispatch(ids);}
  async recover():Promise<void> {
    if(this.scanning) return;
    this.scanning=true;
    try {
      await this.db.query(`WITH expired AS (SELECT id FROM recurring_trip_enrollment_occurrences
        WHERE released_at IS NULL AND booking_id IS NULL AND priority_until<=clock_timestamp()
        ORDER BY priority_until,id LIMIT 100 FOR UPDATE SKIP LOCKED)
        UPDATE recurring_trip_enrollment_occurrences r SET released_at=clock_timestamp(),release_reason='EXPIRED',state='SKIPPED',
          reason_code='EXPIRED',updated_at=clock_timestamp() FROM expired WHERE r.id=expired.id`);
      await this.dispatch();
    } catch {this.logger.warn('Chưa phục hồi được công việc định kỳ; sẽ thử lại.');}
    finally {this.scanning=false;}
  }
  private async dispatch(ids?:string[]):Promise<void> {
    try {
      const rows=await this.db.query(`WITH due AS (
        SELECT id FROM recurring_work_outbox WHERE due_at<=clock_timestamp()
          AND ((state='PENDING' AND retry_at<=clock_timestamp()) OR (state='RUNNING' AND lease_until<=clock_timestamp()))
          AND (dispatched_at IS NULL OR dispatched_at<=clock_timestamp()-interval '30 seconds')
          ${ids?'AND id=ANY($1::uuid[])':''}
        ORDER BY due_at,id LIMIT 100 FOR UPDATE SKIP LOCKED
      ), dispatched AS (UPDATE recurring_work_outbox w SET dispatch_generation=dispatch_generation+1,dispatched_at=clock_timestamp(),updated_at=clock_timestamp()
        FROM due WHERE w.id=due.id RETURNING w.id,w.kind,w.dispatch_generation) SELECT * FROM dispatched`,ids?[ids]:[]);
      await Promise.all(rows.map(async row=>{
        let timeout:NodeJS.Timeout|undefined;
        try {
          const queue=row.kind===RecurringWorkKind.PROCESS_ENROLLMENT_OCCURRENCE?this.enrollment:this.publication;
          await Promise.race([queue.add('execute',{workId:row.id},{jobId:`recurring-${row.id}-${row.dispatch_generation}`,attempts:1,
            removeOnComplete:{age:86400,count:1000},removeOnFail:{age:7*86400,count:10000}}),
            new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Redis timeout')),3000);})]);
        } catch {
          await this.db.query(`UPDATE recurring_work_outbox SET dispatched_at=NULL WHERE id=$1 AND dispatch_generation=$2
            AND state IN ('PENDING','RUNNING')`,[row.id,row.dispatch_generation]).catch(()=>undefined);
          this.logger.warn({message:'Chưa enqueue được công việc định kỳ; PostgreSQL giữ ý định để phục hồi.',workId:row.id});
        } finally {if(timeout) clearTimeout(timeout);}
      }));
    } catch {this.logger.warn('Chưa enqueue được công việc định kỳ; sẽ phục hồi sau.');}
  }
}
