import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('booking_segments')
@Index(['bookingId', 'tripLegId'], { unique: true })
export class BookingSegment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'booking_id', type: 'uuid' }) bookingId: string;
  @Column({ name: 'trip_id', type: 'uuid' }) tripId: string;
  @Column({ name: 'trip_leg_id', type: 'uuid' }) tripLegId: string;
  @Column({ name: 'start_fraction', type: 'decimal', precision: 12, scale: 9 }) startFraction: string;
  @Column({ name: 'end_fraction', type: 'decimal', precision: 12, scale: 9 }) endFraction: string;
  @Column({ name: 'seats_booked', type: 'int' }) seatsBooked: number;
  @Column({ name: 'segment_amount', type: 'decimal', precision: 12, scale: 2, default: 0 }) segmentAmount: string;
  @Column({ name: 'finalized_at', type: 'timestamptz', nullable: true }) finalizedAt: Date | null;
}
