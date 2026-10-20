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
import { Field, ID, Int, Float, ObjectType } from '@nestjs/graphql';
import { BookingStatus } from '../enums/booking-status.enum';
import { Trip } from '../../trips/entities/trip.entity';
import { User } from '../../users/entities/user.entity';
import { TripStop } from '../../trips/entities/trip-stop.entity';

@ObjectType()
@Entity('bookings')
export class Booking {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Field(() => String)
  @Column({ name: 'booking_code', type: 'varchar', length: 50, unique: true })
  bookingCode: string;

  @Field(() => ID)
  @Column({ name: 'trip_id', type: 'uuid' })
  @Index()
  tripId: string;

  @Field(() => Trip, { nullable: true })
  @ManyToOne(() => Trip, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip?: Trip;

  @Field(() => ID)
  @Column({ name: 'passenger_id', type: 'uuid' })
  @Index()
  passengerId: string;

  @Field(() => User, { nullable: true })
  @ManyToOne(() => User)
  @JoinColumn({ name: 'passenger_id' })
  passenger?: User;

  @Field(() => ID)
  @Column({ name: 'pickup_stop_id', type: 'uuid' })
  pickupStopId: string;

  @Field(() => TripStop, { nullable: true })
  @ManyToOne(() => TripStop)
  @JoinColumn({ name: 'pickup_stop_id' })
  pickupStop?: TripStop;

  @Field(() => ID)
  @Column({ name: 'dropoff_stop_id', type: 'uuid' })
  dropoffStopId: string;

  @Field(() => TripStop, { nullable: true })
  @ManyToOne(() => TripStop)
  @JoinColumn({ name: 'dropoff_stop_id' })
  dropoffStop?: TripStop;

  @Field(() => Int)
  @Column({ name: 'seats_booked', type: 'int', default: 1 })
  seatsBooked: number;

  @Field(() => Float)
  @Column({ name: 'total_amount', type: 'decimal', precision: 12, scale: 2 })
  totalAmount: number;

  @Field(() => BookingStatus)
  @Column({
    type: 'enum',
    enum: BookingStatus,
    default: BookingStatus.PENDING,
  })
  @Index()
  status: BookingStatus;

  @Field(() => String, { nullable: true })
  @Column({ name: 'cancellation_reason', type: 'text', nullable: true })
  cancellationReason?: string;

  @Field(() => ID, { nullable: true })
  @Column({ name: 'cancelled_by', type: 'uuid', nullable: true })
  cancelledBy?: string;

  @Field(() => Date)
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Field(() => Date)
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Field(() => Date, { nullable: true })
  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true })
  confirmedAt?: Date;

  @Field(() => Date, { nullable: true })
  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt?: Date;

  @Field(() => Date, { nullable: true })
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt?: Date;

  @Field(() => Int, { nullable: true, description: 'Điểm đánh giá của người dùng hiện tại cho cuốc xe này' })
  myRating?: number;
}
