import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { RecurringScope, RecurringSpan, DatedEnrollmentState, RecurringReasonCode } from '../recurring/recurring-enrollment.types';
import type { PriorityReleaseReason } from '../../trips/recurring-priority.types';
@Entity('recurring_trip_enrollment_occurrences')
@Index(['enrollmentId','occurrenceId'],{unique:true})
export class RecurringTripEnrollmentOccurrence {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({name:'enrollment_id',type:'uuid'}) enrollmentId: string;
  @Column({name:'occurrence_id',type:'uuid'}) occurrenceId: string;
  @Column({name:'template_id',type:'uuid'}) templateId: string;
  @Column({name:'passenger_id',type:'uuid'}) passengerId: string;
  @Column({name:'trip_id',type:'uuid'}) tripId: string;
  @Column({name:'seats_booked',type:'integer'}) seatsBooked: number;
  @Column({type:'jsonb',default:() => "'[]'::jsonb"}) spans: RecurringSpan[];
  @Column({name:'consent_snapshot',type:'jsonb'}) consentSnapshot: RecurringScope;
  @Column({name:'priority_until',type:'timestamptz',nullable:true}) priorityUntil: Date | null;
  @Column({name:'released_at',type:'timestamptz',nullable:true}) releasedAt: Date | null;
  @Column({name:'release_reason',type:'varchar',length:32,nullable:true}) releaseReason: PriorityReleaseReason | null;
  @Column({type:'varchar',length:16,default:'READY'}) state: DatedEnrollmentState;
  @Column({name:'reason_code',type:'varchar',length:40,nullable:true}) reasonCode: RecurringReasonCode | null;
  @Column({name:'booking_id',type:'uuid',nullable:true}) bookingId: string | null;
  @CreateDateColumn({name:'created_at',type:'timestamptz'}) createdAt: Date;
  @UpdateDateColumn({name:'updated_at',type:'timestamptz'}) updatedAt: Date;
}
