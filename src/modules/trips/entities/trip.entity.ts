import { BookingPointPolicy } from '../enums/booking-point-policy.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  JoinColumn,
  Index,
} from "typeorm";
import { Field, ID, Float, Int, ObjectType } from "@nestjs/graphql";
import { TripStatus } from "../enums/trip-status.enum";
import { LuggageCapacity } from "../enums/luggage-capacity.enum";
import { User } from "../../users/entities/user.entity";
import { Vehicle } from "../../vehicles/entities/vehicle.entity";
import { TripStop } from "./trip-stop.entity";
import { TripPricing } from "./trip-pricing.entity";

@ObjectType()
@Entity("trips")
export class Trip {
  @Field(() => String, { nullable: true }) historyCollectedAmount?: string;
  @Field(() => String, { nullable: true }) historyNetCollectedAmount?: string;
  @Field(()=>ID,{nullable:true}) recurringTemplateId?:string|null;
  @Field(()=>ID,{nullable:true}) recurringOccurrenceId?:string|null;
  @Field(() => Int) @Column({ type: "integer", default: 1 }) revision: number;
  @Field(() => Date, { nullable: true })
  @Column({
    name: "original_departure_time",
    type: "timestamptz",
    nullable: true,
  })
  originalDepartureTime?: Date;
  @Field(() => ID, { nullable: true })
  @Column({ name: "replacement_trip_id", type: "uuid", nullable: true })
  replacementTripId?: string;

  @Column({
    name: "journey_fare_policy_version",
    type: "smallint",
    nullable: true,
    default: 2,
  })
  journeyFarePolicyVersion?: number;
  @Field(() => Date, { nullable: true })
  @Column({ name: "actual_started_at", type: "timestamptz", nullable: true })
  actualStartedAt?: Date;
  @Field(() => Date, { nullable: true })
  @Column({ name: "actual_completed_at", type: "timestamptz", nullable: true })
  actualCompletedAt?: Date;
  @Column({
    name: "platform_fee_percent_snapshot",
    type: "numeric",
    precision: 5,
    scale: 2,
    nullable: true,
  })
  platformFeePercentSnapshot?: string;

  @Column({ name: "wallet_fee_collection_enabled", type: "boolean", default: false })
  walletFeeCollectionEnabled: boolean;

  @Field(() => ID)
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Field(() => ID)
  @Column({ name: "driver_id", type: "uuid" })
  @Index()
  driverId: string;

  @Field(() => User, { nullable: true })
  @ManyToOne(() => User)
  @JoinColumn({ name: "driver_id" })
  driver?: User;

  @Field(() => ID)
  @Column({ name: "vehicle_id", type: "uuid" })
  @Index()
  vehicleId: string;

  @Field(() => Vehicle, { nullable: true })
  @ManyToOne(() => Vehicle)
  @JoinColumn({ name: "vehicle_id" })
  vehicle?: Vehicle;

  @Field(() => Date)
  @Column({ name: "departure_time", type: "timestamptz" })
  @Index()
  departureTime: Date;

  @Field(() => Date)
  @Column({ name: "estimated_arrival_time", type: "timestamptz" })
  estimatedArrivalTime: Date;

  @Field(() => Int)
  @Column({ name: "total_seats_offered", type: "int" })
  totalSeatsOffered: number;

  @Field(() => Int)
  @Column({ name: "available_seats", type: "int" })
  availableSeats: number;

  @Field(() => LuggageCapacity)
  @Column({
    name: "luggage_allowed",
    type: "enum",
    enum: LuggageCapacity,
    default: LuggageCapacity.MEDIUM,
  })
  luggageAllowed: LuggageCapacity;

  @Field(() => Boolean)
  @Column({ name: "is_instant_booking", type: "boolean", default: false })
  isInstantBooking: boolean;

  @Field(() => BookingPointPolicy, { nullable: true })
  @Column({ name: 'booking_point_policy', type: 'text', nullable: true })
  bookingPointPolicy?: BookingPointPolicy | null;

  @Field(() => String, { nullable: true })
  @Column({ name: "route_polyline", type: "text", nullable: true })
  routePolyline: string;

  @Column({
    name: "route_geometry",
    type: "geometry",
    spatialFeatureType: "LineString",
    srid: 4326,
    nullable: true,
  })
  routeGeometry?: any;

  @Field(() => Float)
  @Column({
    name: "total_distance_km",
    type: "decimal",
    precision: 6,
    scale: 2,
    transformer: {
      to: (value: number) => value,
      from: (value: string) => parseFloat(value),
    },
  })
  totalDistanceKm: number;

  @Field(() => Int)
  @Column({ name: "total_duration_minutes", type: "int" })
  totalDurationMinutes: number;

  @Column({
    name: "max_stop_wait_minutes_snapshot",
    type: "int",
    nullable: true,
  })
  maxStopWaitMinutesSnapshot?: number;

  @Field(() => TripStatus)
  @Column({
    name: "status",
    type: "enum",
    enum: TripStatus,
    default: TripStatus.PUBLISHED,
  })
  @Index()
  status: TripStatus;

  @Field(() => String, { nullable: true })
  @Column({ name: "driver_notes", type: "text", nullable: true })
  driverNotes?: string;

  @Field(() => String, { nullable: true })
  @Column({ name: "cancellation_reason", type: "text", nullable: true })
  cancellationReason?: string;

  @Field(() => ID, { nullable: true })
  @Column({ name: "cancelled_by", type: "uuid", nullable: true })
  cancelledBy?: string | null;

  @Field(() => [TripStop], { nullable: "items" })
  @OneToMany(() => TripStop, (stop) => stop.trip, { cascade: true })
  stops: TripStop[];

  @Field(() => TripPricing, { nullable: true })
  @OneToOne(() => TripPricing, (pricing) => pricing.trip, { cascade: true })
  pricing: TripPricing;

  @Field(() => Date)
  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;

  @Field(() => Date)
  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt: Date;
}
