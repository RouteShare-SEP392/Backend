import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ObjectType, Field, ID, Int } from '@nestjs/graphql';
import { ViolationType } from '../enums/violation-type.enum';
import { PenaltyAction } from '../enums/penalty-action.enum';
import { User } from '../../users/entities/user.entity';

@ObjectType({ description: 'Bản ghi vi phạm quy chế hoạt động của tài xế' })
@Entity('driver_violations')
@Index(['driverId', 'violationType'])
@Index(['tripId'])
@Index('UQ_driver_violations_trip_type', ['tripId', 'violationType'], { unique: true })
export class DriverViolation {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Field(() => ID)
  @Column({ name: 'driver_id', type: 'uuid' })
  driverId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'driver_id' })
  driver: User;

  @Field(() => ID)
  @Column({ name: 'trip_id', type: 'uuid' })
  tripId: string;

  @Field(() => ViolationType)
  @Column({
    name: 'violation_type',
    type: 'enum',
    enum: ViolationType,
  })
  violationType: ViolationType;

  @Field(() => PenaltyAction)
  @Column({
    name: 'penalty_action',
    type: 'enum',
    enum: PenaltyAction,
    default: PenaltyAction.NONE,
  })
  penaltyAction: PenaltyAction;

  @Field(() => Int)
  @Column({ name: 'affected_passengers_count', type: 'int', default: 0 })
  affectedPassengersCount: number;

  @Field({ nullable: true })
  @Column({ name: 'penalty_until', type: 'timestamptz', nullable: true })
  penaltyUntil?: Date;

  @Field(() => Boolean)
  @Column({ name: 'is_forgiven', type: 'boolean', default: false })
  isForgiven: boolean;

  @Field(() => ID, { nullable: true })
  @Column({ name: 'forgiven_by', type: 'uuid', nullable: true })
  forgivenBy?: string;

  @Field({ nullable: true })
  @Column({ name: 'forgiven_reason', type: 'text', nullable: true })
  forgivenReason?: string;

  @Field()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
