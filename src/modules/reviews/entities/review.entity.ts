import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import { ReviewRole } from '../enums/review-role.enum';
import { Trip } from '../../trips/entities/trip.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { User } from '../../users/entities/user.entity';

@ObjectType()
@Entity('reviews')
@Unique(['bookingId', 'reviewerId'])
export class Review {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Field(() => ID)
  @Column({ name: 'trip_id', type: 'uuid' })
  @Index()
  tripId: string;

  @Field(() => Trip, { nullable: true })
  @ManyToOne(() => Trip, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip?: Trip;

  @Field(() => ID)
  @Column({ name: 'booking_id', type: 'uuid' })
  @Index()
  bookingId: string;

  @Field(() => Booking, { nullable: true })
  @ManyToOne(() => Booking, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'booking_id' })
  booking?: Booking;

  @Field(() => ID)
  @Column({ name: 'reviewer_id', type: 'uuid' })
  @Index()
  reviewerId: string;

  @Field(() => User, { nullable: true })
  @ManyToOne(() => User)
  @JoinColumn({ name: 'reviewer_id' })
  reviewer?: User;

  @Field(() => ID)
  @Column({ name: 'reviewee_id', type: 'uuid' })
  @Index()
  revieweeId: string;

  @Field(() => User, { nullable: true })
  @ManyToOne(() => User)
  @JoinColumn({ name: 'reviewee_id' })
  reviewee?: User;

  @Field(() => ReviewRole)
  @Column({
    type: 'enum',
    enum: ReviewRole,
  })
  role: ReviewRole;

  @Field(() => Int)
  @Column({ type: 'int' })
  rating: number;

  @Field(() => String, { nullable: true })
  @Column({ type: 'text', nullable: true })
  comment?: string;

  @Field(() => Date)
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
