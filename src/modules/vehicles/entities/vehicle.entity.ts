import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { ObjectType, Field, ID, Int } from '@nestjs/graphql';
import { DriverProfile } from '../../drivers/entities/driver-profile.entity';
import { VehicleType } from '../enums/vehicle-type.enum';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { VehicleVerification } from './vehicle-verification.entity';

@ObjectType()
@Entity('vehicles')
export class Vehicle {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'driver_profile_id' })
  driverProfileId: string;

  @Field(() => DriverProfile)
  @ManyToOne(() => DriverProfile, (dp) => dp.vehicles, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'driver_profile_id' })
  driverProfile: DriverProfile;

  @Field()
  @Column()
  make: string;

  @Field()
  @Column()
  model: string;

  @Field(() => Int, { nullable: true })
  @Column({ type: 'int', nullable: true })
  year?: number;

  @Field()
  @Column()
  color: string;

  @Field()
  @Index({ unique: true })
  @Column({ name: 'plate_number', unique: true })
  plateNumber: string;

  @Field(() => VehicleType)
  @Column({
    name: 'vehicle_type',
    type: 'enum',
    enum: VehicleType,
    default: VehicleType.CAR_4_SEATS,
  })
  vehicleType: VehicleType;

  @Field(() => Int)
  @Column({ name: 'seat_capacity', type: 'int', default: 3 })
  seatCapacity: number;

  @Field({ nullable: true })
  @Column({ name: 'photo_url', nullable: true })
  photoUrl?: string;

  @Field(() => [String], { nullable: true })
  @Column({ name: 'comfort_features', type: 'text', array: true, default: '{}' })
  comfortFeatures: string[];

  @Field(() => VerificationStatus)
  @Column({
    name: 'verification_status',
    type: 'enum',
    enum: VerificationStatus,
    default: VerificationStatus.NOT_SUBMITTED,
  })
  verificationStatus: VerificationStatus;

  @Field({ nullable: true })
  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt?: Date;

  @Field({ nullable: true })
  @Column({ name: 'reject_reason', type: 'text', nullable: true })
  rejectReason?: string;

  @Field(() => Boolean)
  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @Field(() => [VehicleVerification], { nullable: true })
  @OneToMany(() => VehicleVerification, (vv) => vv.vehicle)
  verifications: VehicleVerification[];

  @Field()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
