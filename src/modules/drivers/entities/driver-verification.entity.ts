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
import { DriverProfile } from './driver-profile.entity';
import { User } from '../../users/entities/user.entity';
import { DriverVerificationType } from '../enums/driver-verification-type.enum';
import { LicenseClass } from '../enums/license-class.enum';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';

@ObjectType()
@Entity('driver_verifications')
@Index(['driverProfileId', 'type'])
export class DriverVerification {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'driver_profile_id' })
  driverProfileId: string;

  @Field(() => DriverProfile)
  @ManyToOne(() => DriverProfile, (dp) => dp.verifications, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'driver_profile_id' })
  driverProfile: DriverProfile;

  @Field(() => DriverVerificationType)
  @Column({
    type: 'enum',
    enum: DriverVerificationType,
  })
  type: DriverVerificationType;

  @Field(() => LicenseClass, { nullable: true })
  @Column({
    name: 'license_class',
    type: 'enum',
    enum: LicenseClass,
    nullable: true,
  })
  licenseClass?: LicenseClass;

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
