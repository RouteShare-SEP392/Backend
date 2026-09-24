import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  JoinColumn,
} from 'typeorm';
import { Field, ID, Float, ObjectType } from '@nestjs/graphql';
import { Trip } from './trip.entity';

@ObjectType()
@Entity('trip_pricing')
export class TripPricing {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'trip_id', type: 'uuid', unique: true })
  tripId: string;

  @OneToOne(() => Trip, (trip) => trip.pricing, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: Trip;

  @Field(() => Float)
  @Column({
    name: 'base_cost_per_km',
    type: 'decimal',
    precision: 10,
    scale: 2,
    transformer: {
      to: (value: number) => value,
      from: (value: string) => parseFloat(value),
    },
  })
  baseCostPerKm: number;

  @Field(() => Float)
  @Column({
    name: 'total_estimated_fare',
    type: 'decimal',
    precision: 12,
    scale: 2,
    transformer: {
      to: (value: number) => value,
      from: (value: string) => parseFloat(value),
    },
  })
  totalEstimatedFare: number;
}
