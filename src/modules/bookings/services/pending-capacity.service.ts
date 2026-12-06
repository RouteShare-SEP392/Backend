import { availableWithPriority } from '../../trips/engines/recurring-priority.engine';
import { readRecurringPriority } from '../../trips/services/recurring/recurring-priority-data';
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Trip } from '../../trips/entities/trip.entity';
import { Booking } from '../entities/booking.entity';
import { BookingStatus } from '../enums/booking-status.enum';
import { BookingRejectionReason } from '../enums/booking-rejection-reason.enum';
import { LegSpan, minimumAvailableSeats } from '../engines/seat-capacity.engine';
import { BookingWalletHoldService } from '../../wallets/services/accounts/booking-wallet-hold.service';

@Injectable()
export class PendingCapacityService {
  constructor(private readonly walletHolds?: BookingWalletHoldService) {}
  async rejectUnfillable(manager: EntityManager, trip: Trip, now = new Date()): Promise<Booking[]> {
    const repository = manager.getRepository(Booking);
    const pending = await repository.find({
      where: {tripId: trip.id, status: BookingStatus.PENDING},
      order: { passengerId: 'ASC', id: 'ASC' },
    });
    if (!pending.length) return [];
    const rows: Array<{booking_id: string; trip_leg_id: string; start_fraction: string;
      end_fraction: string; seats_booked: number; status: BookingStatus}> = await manager.query(`
      SELECT s.booking_id,s.trip_leg_id,s.start_fraction,s.end_fraction,s.seats_booked,b.status
      FROM booking_segments s JOIN bookings b ON b.id=s.booking_id
      WHERE s.trip_id=$1 AND b.status IN ('PENDING','CONFIRMED')`, [trip.id]);
    const confirmed: Array<LegSpan & {seatsBooked: number}> = rows.filter(row => row.status === BookingStatus.CONFIRMED)
      .map(row => ({tripLegId: row.trip_leg_id, startFraction: row.start_fraction,
        endFraction: row.end_fraction, seatsBooked: Number(row.seats_booked)}));
    const pendingSpans = new Map<string, LegSpan[]>();
    for (const row of rows.filter(row => row.status === BookingStatus.PENDING)) {
      const spans = pendingSpans.get(row.booking_id) ?? [];
      spans.push({tripLegId: row.trip_leg_id, startFraction: row.start_fraction, endFraction: row.end_fraction});
      pendingSpans.set(row.booking_id, spans);
    }
    const rights=(await readRecurringPriority(manager,[trip.id])).get(trip.id)?.rights??[];
    const rejected: Booking[] = [];
    for (const booking of pending) {
      if (booking.expiresAt && booking.expiresAt <= now) continue;
      const spans = pendingSpans.get(booking.id);
      if (!spans?.length) throw new Error(`Booking ${booking.id} không có chặng.`);
      if (availableWithPriority(trip.totalSeatsOffered,spans,confirmed,rights,booking.passengerId) >= booking.seatsBooked) continue;
      booking.status = BookingStatus.REJECTED;
      booking.rejectionReasonCode = BookingRejectionReason.SEATS_UNAVAILABLE;
      booking.driverRejectionExplanation = null;
      booking.transitionVersion += 1;
      await repository.save(booking);
      await this.walletHolds?.release(manager, booking.id);
      rejected.push(booking);
    }
    return rejected;
  }
}
