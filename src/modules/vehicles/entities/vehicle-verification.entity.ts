import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ObjectType, Field, ID } from '@nestjs/graphql';
import { Vehicle } from './vehicle.entity';
import { User } from '../../users/entities/user.entity';
import { VehicleVerificationType } from '../enums/vehicle-verification-type.enum';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';

@ObjectType()
@Entity('vehicle_verifications')
@Index(['vehicleId', 'documentType'])
export class VehicleVerification {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'vehicle_id' })
  vehicleId: string;

  @Field(() => Vehicle)
  @ManyToOne(() => Vehicle, (v) => v.verifications, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vehicle_id' })
  vehicle: Vehicle;

  @Field(() => VehicleVerificationType)
  @Column({
    name: 'document_type',
    type: 'enum',
    enum: VehicleVerificationType,
    default: VehicleVerificationType.VEHICLE_REGISTRATION,
  })
  documentType: VehicleVerificationType;

  @Field()
  @Column({ name: 'document_number' })
  documentNumber: string;

  @Field()
  @Column({ name: 'front_photo_url' })
  frontPhotoUrl: string;

  @Field({ nullable: true })
  @Column({ name: 'back_photo_url', nullable: true })
  backPhotoUrl?: string;

  @Field(() => VerificationStatus)
  @Column({
    type: 'enum',
    enum: VerificationStatus,
    default: VerificationStatus.PENDING,
  })
  status: VerificationStatus;

  @Field({ nullable: true })
  @Column({ name: 'reject_reason', type: 'text', nullable: true })
  rejectReason?: string;

  @Column({ name: 'reviewed_by', nullable: true })
  reviewedById?: string;

  @Field(() => User, { nullable: true })
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reviewed_by' })
  reviewedBy?: User;

  @Field({ nullable: true })
  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt?: Date;

  @Field()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
