import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('recurring_trip_enrollment_changes')
@Index(['actorId','clientRequestId'],{unique:true})
export class RecurringTripEnrollmentChange {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({name:'enrollment_id',type:'uuid'}) enrollmentId: string;
  @Column({name:'actor_id',type:'uuid'}) actorId: string;
  @Column({name:'client_request_id',type:'uuid'}) clientRequestId: string;
  @Column({type:'varchar',length:64}) fingerprint: string;
  @Column({type:'varchar',length:32}) operation: string;
  @Column({name:'before_values',type:'jsonb',nullable:true}) beforeValues: Record<string,unknown> | null;
  @Column({name:'after_values',type:'jsonb'}) afterValues: Record<string,unknown>;
  @Column({type:'jsonb'}) result: Record<string,unknown>;
  @CreateDateColumn({name:'created_at',type:'timestamptz'}) createdAt: Date;
}
