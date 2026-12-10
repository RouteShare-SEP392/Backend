import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Field, ID, Float, Int, ObjectType } from '@nestjs/graphql';
import { StopType } from '../enums/stop-type.enum';
import { Trip } from './trip.entity';

@ObjectType()
@Entity('trip_stops')
@Index(['tripId', 'sequenceOrder'], { unique: true })
export class TripStop {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'trip_id', type: 'uuid' })
  tripId: string;

  @ManyToOne(() => Trip, (trip) => trip.stops, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: Trip;

  @Field(() => Int)
  @Column({ name: 'sequence_order', type: 'int' })
  sequenceOrder: number;

  @Field(() => String)
  @Column({ name: 'stop_name', type: 'varchar', length: 255 })
  stopName: string;

  @Field(() => String)
  @Column({ name: 'stop_address', type: 'text' })
  stopAddress: string;

  @Field(() => StopType)
  @Column({ name: 'stop_type', type: 'enum', enum: StopType })
  stopType: StopType;

  @Field(() => Boolean)
  @Column({ name: 'allows_pickup', type: 'boolean', default: false })
  allowsPickup: boolean;

  @Field(() => Boolean)
  @Column({ name: 'allows_dropoff', type: 'boolean', default: false })
  allowsDropoff: boolean;

  @Field(() => Float)
  @Column({ name: 'latitude', type: 'decimal', precision: 10, scale: 7 })
  latitude: number;

  @Field(() => Float)
  @Column({ name: 'longitude', type: 'decimal', precision: 10, scale: 7 })
  longitude: number;

  @Column({
    type: 'geometry',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
  })
  location: any;

  @Field(() => Date)
  @Column({ name: 'planned_arrival_time', type: 'timestamptz' })
  plannedArrivalTime: Date;

  @Field(() => Date)
  @Column({ name: 'planned_departure_time', type: 'timestamptz' })
  plannedDepartureTime: Date;
}
