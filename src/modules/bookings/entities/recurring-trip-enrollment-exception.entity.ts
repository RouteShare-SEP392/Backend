import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('recurring_trip_enrollment_exceptions')
export class RecurringTripEnrollmentException {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({name:'enrollment_id',type:'uuid'}) enrollmentId: string;
  @Column({name:'from_local_date',type:'date'}) fromLocalDate: string;
  @Column({name:'through_local_date',type:'date'}) throughLocalDate: string;
  @Column({type:'varchar',length:32}) reason: 'SKIPPED' | 'CANCELLED' | 'DECLINED';
  @Column({name:'actor_id',type:'uuid'}) actorId: string;
  @CreateDateColumn({name:'created_at',type:'timestamptz'}) createdAt: Date;
}
