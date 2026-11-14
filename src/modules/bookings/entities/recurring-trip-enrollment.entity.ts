import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { EnrollmentMode, EnrollmentStatus, RecurringScope, TemplatePositions } from '../recurring/recurring-enrollment.types';
@Entity('recurring_trip_enrollments')
@Index(['templateId','status'])
export class RecurringTripEnrollment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({name:'template_id',type:'uuid'}) templateId: string;
  @Column({name:'passenger_id',type:'uuid'}) passengerId: string;
  @Column({type:'varchar',length:20}) mode: EnrollmentMode;
  @Column({type:'varchar',length:24,default:EnrollmentStatus.PENDING_APPROVAL}) status: EnrollmentStatus;
  @Column({type:'integer',default:1}) version: number;
  @Column({name:'template_version',type:'integer'}) templateVersion: number;
  @Column({type:'jsonb'}) scope: RecurringScope;
  @Column({name:'pending_weekdays',type:'smallint',array:true,nullable:true}) pendingWeekdays: number[] | null;
  @Column({name:'approved_scope',type:'jsonb',nullable:true}) approvedScope: RecurringScope | null;
  @Column({name:'consent_version',type:'integer',default:1}) consentVersion: number;
  @Column({name:'approved_consent_version',type:'integer',nullable:true}) approvedConsentVersion: number | null;
  @Column({name:'seats_booked',type:'integer'}) seatsBooked: number;
  @Column({name:'route_positions',type:'jsonb',nullable:true}) routePositions: TemplatePositions | null;
  @Column({name:'approved_at',type:'timestamptz',nullable:true}) approvedAt: Date | null;
  @Column({name:'stopped_at',type:'timestamptz',nullable:true}) stoppedAt: Date | null;
  @Column({name:'stopped_by',type:'uuid',nullable:true}) stoppedBy: string | null;
  @CreateDateColumn({name:'created_at',type:'timestamptz'}) createdAt: Date;
  @UpdateDateColumn({name:'updated_at',type:'timestamptz'}) updatedAt: Date;
}
