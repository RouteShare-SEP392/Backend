import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Trip } from './trip.entity';
import { TripRouteLeg } from './trip-route-leg.entity';
import { TripStop } from './trip-stop.entity';

@Entity('trip_legs')
@Index(['tripId', 'sequenceOrder'], { unique: true })
export class TripLeg {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'trip_id', type: 'uuid' }) tripId: string;
  @ManyToOne(() => Trip, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'trip_id' }) trip: Trip;
  @Column({ name: 'route_leg_id', type: 'uuid', unique: true }) routeLegId: string;
  @ManyToOne(() => TripRouteLeg) @JoinColumn({ name: 'route_leg_id' }) routeLeg: TripRouteLeg;
  @Column({ name: 'from_stop_id', type: 'uuid' }) fromStopId: string;
  @ManyToOne(() => TripStop) @JoinColumn({ name: 'from_stop_id' }) fromStop: TripStop;
  @Column({ name: 'to_stop_id', type: 'uuid' }) toStopId: string;
  @ManyToOne(() => TripStop) @JoinColumn({ name: 'to_stop_id' }) toStop: TripStop;
  @Column({ name: 'sequence_order', type: 'int' }) sequenceOrder: number;
  @Column({ name: 'distance_meters', type: 'int' }) distanceMeters: number;
  @Column({ name: 'cost_per_km', type: 'decimal', precision: 10, scale: 2 }) costPerKm: string;
  @Column({ name: 'segment_cost', type: 'decimal', precision: 12, scale: 2 }) segmentCost: string;
}
