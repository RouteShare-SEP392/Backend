import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { RecurringWorkKind, RecurringWorkState } from '../recurring-work.types';
@Entity('recurring_work_outbox')
export class RecurringWorkOutbox {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({name:'operation_key',type:'varchar',length:240,unique:true}) operationKey: string;
  @Column({type:'varchar',length:40}) kind: RecurringWorkKind;
  @Column({name:'template_id',type:'uuid'}) templateId: string;
  @Column({name:'template_version',type:'integer'}) templateVersion: number;
  @Column({name:'authorization_version',type:'integer'}) authorizationVersion: number;
  @Column({name:'enrollment_id',type:'uuid',nullable:true}) enrollmentId: string | null;
  @Column({name:'occurrence_id',type:'uuid',nullable:true}) occurrenceId: string | null;
  @Column({type:'jsonb',default:() => "'[]'::jsonb"}) dates: string[];
  @Column({type:'varchar',length:16,default:'PENDING'}) state: RecurringWorkState;
  @Column({name:'due_at',type:'timestamptz'}) dueAt: Date;
  @Column({name:'retry_at',type:'timestamptz',default:() => 'now()'}) retryAt: Date;
  @Column({name:'lease_token',type:'uuid',nullable:true}) leaseToken: string | null;
  @Column({name:'lease_until',type:'timestamptz',nullable:true}) leaseUntil: Date | null;
  @Column({type:'integer',default:0}) attempts: number;
  @Column({name:'dispatch_generation',type:'integer',default:0}) dispatchGeneration: number;
  @Column({name:'dispatched_at',type:'timestamptz',nullable:true}) dispatchedAt: Date | null;
  @Column({type:'jsonb',nullable:true}) result: Record<string,unknown> | null;
  @Column({name:'last_error_code',type:'varchar',length:40,nullable:true}) lastErrorCode: string | null;
  @CreateDateColumn({name:'created_at',type:'timestamptz'}) createdAt: Date;
  @UpdateDateColumn({name:'updated_at',type:'timestamptz'}) updatedAt: Date;
}
