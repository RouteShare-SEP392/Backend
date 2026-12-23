import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import { Booking } from '../entities/booking.entity';
import { Trip } from '../../trips/entities/trip.entity';
import { CreateBookingInput } from '../dto/create-booking.input';
import { BookingNotificationWork } from '../events/booking-notification-work';
import { BOOKING_EVENTS } from '../events/booking-event.constants';
import { BookingStatus } from '../enums/booking-status.enum';
import { BookingRejectionReason } from '../enums/booking-rejection-reason.enum';
import { FareSpan } from '../engines/estimated-fare.engine';
import { LegSpan } from '../engines/seat-capacity.engine';
export function bookingFingerprint(input: CreateBookingInput): string {
    const canonical = {
      tripId: input.tripId,
      acceptedEstimatedTotalVnd: input.acceptedEstimatedTotalVnd ?? undefined,
      acceptedPickupTime: input.acceptedPickupTime.toISOString(),
      pickup: [
        Number(input.pickup.longitude).toFixed(6),
        Number(input.pickup.latitude).toFixed(6),
      ],
      pickupLabel: input.pickupLabel.trim(),
      pickupTripLegId: input.pickupTripLegId,
      pickupFraction: Number(input.pickupFraction).toFixed(9),
      dropoff: [
        Number(input.dropoff.longitude).toFixed(6),
        Number(input.dropoff.latitude).toFixed(6),
      ],
      dropoffLabel: input.dropoffLabel.trim(),
      dropoffTripLegId: input.dropoffTripLegId,
      dropoffFraction: Number(input.dropoffFraction).toFixed(9),
      seatsBooked: input.seatsBooked,
      acceptedRepeatPassengerDiscountPercent: input.acceptedRepeatPassengerDiscountPercent,
      acceptedPickupSurchargeVnd: input.acceptedPickupSurchargeVnd,
      walletQuoteReference: input.walletQuoteReference ?? undefined,
    };
    return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
  }
export function capacityRejectionWork(
    booking: Booking,
    trip: Trip,
  ): BookingNotificationWork {
    return {
      id: randomUUID(),
      bookingId: booking.id,
      transitionVersion: booking.transitionVersion,
      type: BOOKING_EVENTS.REJECTED,
      tripId: trip.id,
      passengerId: booking.passengerId,
      driverId: trip.driverId,
      actorId: null,
      status: BookingStatus.REJECTED,
      bookingCode: booking.bookingCode,
      estimatedTotalAmount: booking.estimatedTotalAmount,
      rejectionReasonCode: BookingRejectionReason.SEATS_UNAVAILABLE,
    };
  }
export function matchBookingRequest(existing: Booking, fingerprint: string): Booking {
    if (existing.requestFingerprint !== fingerprint)
      throw new ConflictException("Mã yêu cầu đã được dùng cho đặt chỗ khác.");
    return existing;
  }
export async function confirmedSegments(
    manager: EntityManager,
    tripId: string,
  ): Promise<Array<LegSpan & { seatsBooked: number }>> {
    const rows = await manager.query(
      `SELECT s.trip_leg_id,s.start_fraction,s.end_fraction,s.seats_booked
      FROM booking_segments s JOIN bookings b ON b.id=s.booking_id
      WHERE s.trip_id=$1 AND b.status='CONFIRMED'`,
      [tripId],
    );
    return rows.map((r: any) => ({
      tripLegId: r.trip_leg_id,
      startFraction: r.start_fraction,
      endFraction: r.end_fraction,
      seatsBooked: Number(r.seats_booked),
    }));
  }
export async function fareSpans(
    manager: EntityManager,
    spans: readonly LegSpan[],
  ): Promise<FareSpan[]> {
    const rows: Array<{
      id: string;
      distance_meters: number;
      cost_per_km: string;
    }> = await manager.query(
      "SELECT id,distance_meters,cost_per_km FROM trip_legs WHERE id=ANY($1::uuid[])",
      [spans.map((s) => s.tripLegId)],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    return spans.map((s) => {
      const row = byId.get(s.tripLegId);
      if (!row)
        throw new BadRequestException("Chặng đã chọn không còn hợp lệ.");
      return {
        ...s,
        distanceMeters: Number(row.distance_meters),
        costPerKm: row.cost_per_km,
      };
    });
  }
