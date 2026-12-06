import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { bookingWalletMaximum } from '../engines/booking-wallet-maximum.engine';
import type { FareSpan } from '../engines/estimated-fare.engine';

interface BookingWalletQuoteScope {
  passengerId: string;
  tripId: string;
  now: Date;
  pickupAt: Date;
  dropoffAt: Date;
  spans: readonly FareSpan[];
  seats: number;
  discountPercent: number;
  feePercent: string;
}

const vietnamDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

@Injectable()
export class BookingWalletQuoteService {
  constructor(private readonly config: ConfigService) {}

  async quote(manager: EntityManager, scope: BookingWalletQuoteScope) {
    const allowed = this.config
      .get<string>('BOOKING_WALLET_TEST_PASSENGER_IDS', '')
      ?.split(',')
      .map((id) => id.trim());
    if (
      !allowed?.includes(scope.passengerId) ||
      scope.pickupAt <= scope.now ||
      vietnamDay.format(scope.now) !== vietnamDay.format(scope.pickupAt)
    ) {
      return null;
    }

    const [wallet] = await manager.query(
      `SELECT w.available_vnd::text
        FROM driver_wallets w
        JOIN driver_profiles p ON p.user_id = w.driver_id
        JOIN driver_verifications v ON v.driver_profile_id = p.id
        WHERE w.driver_id = $1 AND p.verification_status = 'APPROVED'
          AND v.type = 'IDENTITY_CARD' AND v.status = 'APPROVED'
          AND EXISTS (
            SELECT 1 FROM trips t JOIN driver_wallets receiver ON receiver.driver_id = t.driver_id
            WHERE t.id = $2 AND t.journey_fare_policy_version = 2
          )
          AND NOT EXISTS (
            SELECT 1 FROM recurring_trip_occurrences o WHERE o.current_trip_id = $2
            UNION ALL
            SELECT 1 FROM trip_changes c JOIN recurring_trip_occurrences o
              ON o.template_id::text = c.before_values#>>'{recurring,templateId}'
              AND o.local_date::text = c.before_values#>>'{recurring,localDate}'
              WHERE c.trip_id = $2
          )
        LIMIT 1`,
      [scope.passengerId, scope.tripId],
    );
    if (!wallet) return null;

    const maximumVnd = (
      await bookingWalletMaximum(
        manager,
        scope.spans,
        scope.seats,
        scope.discountPercent,
        scope.feePercent,
      )
    ).toString();
    const reference = createHash('sha256')
      .update(
        JSON.stringify([
          scope.passengerId,
          scope.tripId,
          vietnamDay.format(scope.now),
          scope.pickupAt.toISOString(),
          scope.dropoffAt.toISOString(),
          scope.spans.map((span) => [
            span.tripLegId,
            Number(span.startFraction),
            Number(span.endFraction),
            span.distanceMeters,
            Number(span.costPerKm),
          ]),
          scope.seats,
          scope.discountPercent,
          Number(scope.feePercent),
          maximumVnd,
        ]),
      )
      .digest('hex');
    return {
      maximumVnd,
      availableVnd: String(wallet.available_vnd),
      reference,
    };
  }
}
