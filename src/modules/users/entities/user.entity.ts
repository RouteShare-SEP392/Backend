import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  Index,
} from 'typeorm';
import { ObjectType, Field, ID, Float, Int } from '@nestjs/graphql';
import { UserRole } from '../enums/user-role.enum';
import { UserStatus } from '../enums/user-status.enum';
import { Gender } from '../enums/gender.enum';
import { DriverProfile } from '../../drivers/entities/driver-profile.entity';

@ObjectType()
@Entity('users')
export class User {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Field({ nullable: true })
  @Index({ unique: true })
  @Column({ unique: true, nullable: true })
  phone?: string;

  @Field({ nullable: true })
  @Index({ unique: true })
  @Column({ unique: true, nullable: true })
  email?: string;

  // password_hash is intentionally hidden from GraphQL schema
  @Column({ name: 'password_hash' })
  passwordHash: string;

  @Field()
  @Column({ name: 'full_name' })
  fullName: string;

  @Field({ nullable: true })
  @Column({ name: 'avatar_url', nullable: true })
  avatarUrl?: string;

  @Field({ nullable: true })
  @Column({ type: 'text', nullable: true })
  bio?: string;

  @Field(() => String, { nullable: true })
  @Column({ name: 'date_of_birth', type: 'date', nullable: true })
  dateOfBirth?: string;

  @Field(() => Gender, { nullable: true })
  @Column({
    type: 'enum',
    enum: Gender,
    nullable: true,
  })
  gender?: Gender;

  @Field(() => UserRole)
  @Column({
    type: 'enum',
    enum: UserRole,
    default: UserRole.USER,
  })
  role: UserRole;

  @Field(() => UserStatus)
  @Column({
    type: 'enum',
    enum: UserStatus,
    default: UserStatus.ACTIVE,
  })
  status: UserStatus;

  @Field(() => Float)
  @Column({
    name: 'rating_as_driver',
    type: 'decimal',
    precision: 3,
    scale: 2,
    default: 5.0,
  })
  ratingAsDriver: number;

  @Field(() => Float)
  @Column({
    name: 'rating_as_passenger',
    type: 'decimal',
    precision: 3,
    scale: 2,
    default: 5.0,
  })
  ratingAsPassenger: number;

  @Field(() => Int)
  reviewCountAsDriver: number;

  @Field(() => Int)
  reviewCountAsPassenger: number;

  @Field(() => Int)
  @Column({ name: 'total_rides_as_driver', default: 0 })
  totalRidesAsDriver: number;

  @Field(() => Int)
  @Column({ name: 'total_rides_as_passenger', default: 0 })
  totalRidesAsPassenger: number;

  @Field(() => Boolean)
  @Column({ name: 'is_phone_verified', default: false })
  isPhoneVerified: boolean;

  @Field(() => Boolean)
  @Column({ name: 'is_identity_verified', default: false })
  isIdentityVerified: boolean;

  @Field(() => DriverProfile, { nullable: true })
  @OneToOne(() => DriverProfile, (dp) => dp.user)
  driverProfile?: DriverProfile;

  @Field()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
