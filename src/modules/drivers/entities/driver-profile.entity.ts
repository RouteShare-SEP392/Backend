import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';
import { ObjectType, Field, ID, Int } from '@nestjs/graphql';
import { User } from '../../users/entities/user.entity';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { DriverVerification } from './driver-verification.entity';
import { Vehicle } from '../../vehicles/entities/vehicle.entity';

@ObjectType()
@Entity('driver_profiles')
export class DriverProfile {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', unique: true })
  userId: string;

  @Field(() => User)
  @OneToOne(() => User, (user) => user.driverProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Field({ nullable: true })
  @Column({ type: 'text', nullable: true })
  bio?: string;

  @Field(() => Int)
  @Column({ name: 'experience_years', type: 'int', default: 0 })
  experienceYears: number;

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
  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason?: string;

  @Field(() => Int)
  @Column({ name: 'no_show_strike_count', type: 'int', default: 0 })
  noShowStrikeCount: number;

  @Field({ nullable: true })
  @Column({ name: 'suspended_until', type: 'timestamptz', nullable: true })
  suspendedUntil?: Date;

  @Field(() => [DriverVerification], { nullable: true })
  @OneToMany(() => DriverVerification, (dv) => dv.driverProfile)
  verifications: DriverVerification[];

  @Field(() => [Vehicle], { nullable: true })
  @OneToMany(() => Vehicle, (v) => v.driverProfile)
  vehicles: Vehicle[];

  @Field()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
