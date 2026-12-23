import { compareStops } from '../../engines/meeting-stop-options';
import { MATCHING } from '../../../../core/route-matching.config';
import { availableWithPriority } from '../../engines/recurring-priority.engine';
import { attachRecurringTripTags } from '../recurring/recurring-trip-tags';
import { readRecurringPriority } from '../recurring/recurring-priority-data';
import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { SearchTripsInput } from '../../dto/search-trips.input';
import { TripSearchMatch } from '../../dto/trip-search-match.dto';
import { Trip } from '../../entities/trip.entity';
import { TripLeg } from '../../entities/trip-leg.entity';
import { SettingsService } from '../../../settings/services/settings.service';
import { assertTripHorizon, tripHorizon } from '../../utils/trip-horizon';
import { buildLegSpans, minimumAvailableSeats } from '../../../bookings/engines/seat-capacity.engine';
import { WalkingService } from '../../../maps/services/walking.service';
import { rankWalkingPairs } from './walking-pairs';
import { RouteCandidatePair, TripRouteCandidatesService } from './trip-route-candidates.service';
import { TripStatus } from '../../enums/trip-status.enum';
import { attachSearchFares } from './trip-search-fares';

function byTripId<T extends { tripId: string }>(rows: T[]) {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const group = grouped.get(row.tripId) ?? [];
    group.push(row);
    grouped.set(row.tripId, group);
  }
  return grouped;
}

@Injectable()
export class TripSearchService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settingsService: SettingsService,
    private readonly candidates: TripRouteCandidatesService,
    private readonly walking?: WalkingService,
  ) {}

  async search(input: SearchTripsInput, passengerId?: string): Promise<TripSearchMatch[]> {
    const now = Date.now();
    const requestedAt = new Date(input.departureTime);
    assertTripHorizon(requestedAt, now);
    const settings = await this.settingsService.getAppSettings();
    const pickupRadius = Math.min(
      (input.maxPickupRadiusKm ?? settings.defaultSearchRadiusMeters / 1000) * 1000,
      settings.maxSearchRadiusMeters,
    );
    const dropoffRadius = Math.min(
      (input.maxDropoffRadiusKm ?? settings.defaultSearchRadiusMeters / 1000) * 1000,
      settings.maxSearchRadiusMeters,
    );
    const windowMs =
      Math.min(
        input.timeWindowMinutes ?? settings.defaultSearchTimeWindowMinutes,
        MATCHING.maxSearchTimeWindowMinutes,
      ) * 60000;
    const windowStart = new Date(Math.max(now, requestedAt.getTime() - windowMs));
    const windowEnd = new Date(Math.min(tripHorizon(now).end - 1, requestedAt.getTime() + windowMs));
    if (windowStart > windowEnd) return [];
    const radius = settings.bestMatchRadiusMeters;
    const pairs = await this.candidates.findCandidates(
      input,
      pickupRadius,
      dropoffRadius,
      windowStart,
      windowEnd,
      0,
      undefined,
      passengerId,
      radius,
    );
    if (!pairs.length) return [];
    type Choice = {
      pair: RouteCandidatePair;
      spans: ReturnType<typeof buildLegSpans>;
      available: number;
      protectedSeats: number;
      isBestMatch: boolean;
      offset: number;
    };
    const groups = new Map<string, Choice[]>();
    const intervals = new Map<string, ReturnType<typeof buildLegSpans>>();
    const ids = [...new Set(pairs.map((pair) => pair.tripId))];
    const [trips, legs, occupied, priority] = await Promise.all([
      this.dataSource.getRepository(Trip).find({
        where: { id: In(ids), status: TripStatus.PUBLISHED },
        select: { id: true, totalSeatsOffered: true },
      }),
      this.dataSource
        .getRepository(TripLeg)
        .find({ where: { tripId: In(ids) }, order: { sequenceOrder: 'ASC' } }),
      this.dataSource.query<
        Array<{
          trip_id: string;
          trip_leg_id: string;
          start_fraction: string;
          end_fraction: string;
          seats_booked: number;
        }>
      >(
        `SELECT s.trip_id,s.trip_leg_id,s.start_fraction,s.end_fraction,s.seats_booked
        FROM booking_segments s JOIN bookings b ON b.id=s.booking_id AND b.trip_id=s.trip_id
        WHERE s.trip_id=ANY($1::uuid[]) AND b.status='CONFIRMED'`,
        [ids],
      ),
      readRecurringPriority(this.dataSource, ids),
    ]);
    const byTrip = new Map(trips.map((trip) => [trip.id, trip]));
    const legsByTrip = byTripId(legs);
    const seatsByTrip = byTripId(
      occupied.map((row) => ({
        tripId: row.trip_id,
        tripLegId: row.trip_leg_id,
        startFraction: row.start_fraction,
        endFraction: row.end_fraction,
        seatsBooked: Number(row.seats_booked),
      })),
    );
    for (const pair of pairs) {
      if (pair.pickup.plannedAt.getTime() <= now) continue;
      const group = groups.get(pair.tripId) ?? [];
      if (group.length >= MATCHING.searchPairLimit) continue;
      const trip = byTrip.get(pair.tripId);
      if (!trip) continue;
      const tripLegs = legsByTrip.get(pair.tripId);
      if (!tripLegs) continue;
      const spans = buildLegSpans(pair.pickup, pair.dropoff, tripLegs);
      const confirmed = seatsByTrip.get(pair.tripId) ?? [];
      const available = availableWithPriority(
        trip.totalSeatsOffered,
        spans,
        confirmed,
        priority.get(trip.id)?.rights ?? [],
        passengerId,
      );
      if (available < (input.seatsNeeded ?? 1)) continue;
      group.push({
        pair,
        spans,
        available,
        protectedSeats: minimumAvailableSeats(trip.totalSeatsOffered, spans, confirmed) - available,
        isBestMatch: pair.pickup.distanceMeters <= radius && pair.dropoff.distanceMeters <= radius,
        offset: Math.abs(pair.pickup.plannedAt.getTime() - requestedAt.getTime()),
      });
      groups.set(pair.tripId, group);
    }
    if (!groups.size) return [];

    // Schedule one pair per trip per round. Each directed path shares the session budget.
    const priorityOrder = (a: Choice, b: Choice) =>
      Number(b.isBestMatch) - Number(a.isBestMatch) || a.offset - b.offset;
    const rounds: Choice[][] = [];
    for (const choices of groups.values()) {
      choices.forEach((choice, index) => (rounds[index] ??= []).push(choice));
    }
    const measured = await rankWalkingPairs(
      rounds.flatMap((round) => round.sort(priorityOrder)),
      input.origin,
      input.destination,
      this.walking?.session(),
    );
    const winners = new Map<string, (typeof measured)[number]>();
    for (const choice of measured) {
      const previous=winners.get(choice.pair.tripId);
      if (!previous || (choice.pair.pickup.stopId && compareStops(choice,previous,now,requestedAt.getTime())<0)) winners.set(choice.pair.tripId, choice);
    }
    const selected = [...winners.values()]
      .sort(
        (a, b) =>
          priorityOrder(a, b) ||
          a.score - b.score ||
          a.pair.pickup.distanceMeters +
            a.pair.dropoff.distanceMeters -
            (b.pair.pickup.distanceMeters + b.pair.dropoff.distanceMeters) ||
          a.pair.pickup.plannedAt.getTime() - b.pair.pickup.plannedAt.getTime() ||
          a.pair.tripId.localeCompare(b.pair.tripId),
      )
      .slice(0, settings.searchTripLimit);
    const details = await this.dataSource.getRepository(Trip).find({
      where: { id: In(selected.map((choice) => choice.pair.tripId)), status: TripStatus.PUBLISHED },
      relations: ['stops', 'pricing', 'vehicle', 'vehicle.driverProfile', 'driver'],
    });
    const hydrated = new Map(details.map((trip) => [trip.id, trip]));
    const result: TripSearchMatch[] = [];
    for (const {
      pair,
      spans,
      available,
      protectedSeats,
      pickupWalk,
      dropoffWalk,
      isBestMatch,
    } of selected) {
      const trip = hydrated.get(pair.tripId);
      if (!trip) continue;
      const startStop = Number(pair.pickup.fraction) === 0
        ? trip.stops?.find(stop => stop.sequenceOrder === pair.pickup.sequenceOrder)
        : undefined;
      intervals.set(pair.tripId, spans);
      result.push({
        pickupWalk,
        dropoffWalk,
        trip,
        nearestDropoffLabel: pair.dropoff.meetingLabel,
        hasStopChoices: !!pair.pickup.stopId && (groups.get(pair.tripId)?.length ?? 0)>1,
        nearestPickupDistanceKm: pair.pickup.distanceMeters / 1000,
        nearestDropoffDistanceKm: pair.dropoff.distanceMeters / 1000,
        nearestPickupLabel: pair.pickup.meetingLabel || startStop?.stopName?.trim() || startStop?.stopAddress?.trim() || 'Điểm đón trên tuyến',
        isBestMatch,
        pickupTripLegId: pair.pickup.tripLegId,
        pickupFraction: pair.pickup.fraction,
        pickupLatitude: pair.pickup.latitude,
        pickupLongitude: pair.pickup.longitude,
        plannedPickupTime: pair.pickup.plannedAt,
        dropoffTripLegId: pair.dropoff.tripLegId,
        dropoffFraction: pair.dropoff.fraction,
        dropoffLatitude: pair.dropoff.latitude,
        dropoffLongitude: pair.dropoff.longitude,
        plannedDropoffTime: pair.dropoff.plannedAt,
        availableSeatsOnSegment: available,
        protectedSeatsOnSegment: protectedSeats,
      });
    }
    await attachRecurringTripTags(
      this.dataSource,
      result.map((row) => row.trip),
    );
    if (passengerId) {
      await attachSearchFares(
        this.dataSource,
        result,
        intervals,
        input.seatsNeeded ?? 1,
        settings.repeatPassengerDiscountMaxPercent,
        passengerId,
        settings.bookingPickupSurchargeVnd,
      );
    }
    return result;
  }
}
