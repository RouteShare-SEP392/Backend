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

@Injectable()
export class TripSearchService {
  constructor(private readonly dataSource: DataSource, private readonly settingsService: SettingsService, private readonly candidates: TripRouteCandidatesService, private readonly walking?: WalkingService) {}

  async search(input: SearchTripsInput, passengerId?: string): Promise<TripSearchMatch[]> {
    const now = Date.now();
    const requestedAt = new Date(input.departureTime);
    assertTripHorizon(requestedAt, now);
    const settings = await this.settingsService.getAppSettings();
    const pickupRadius = Math.min((input.maxPickupRadiusKm ?? settings.defaultSearchRadiusMeters / 1000) * 1000, settings.maxSearchRadiusMeters);
    const dropoffRadius = Math.min((input.maxDropoffRadiusKm ?? settings.defaultSearchRadiusMeters / 1000) * 1000, settings.maxSearchRadiusMeters);
    const windowMs = Math.min(input.timeWindowMinutes ?? settings.defaultSearchTimeWindowMinutes, MATCHING.maxSearchTimeWindowMinutes) * 60000;
    const windowStart = new Date(Math.max(now, requestedAt.getTime() - windowMs));
    const windowEnd = new Date(Math.min(tripHorizon(now).end - 1, requestedAt.getTime() + windowMs));
    if (windowStart > windowEnd) return [];
    const result: TripSearchMatch[] = [];
    const groups = new Map<string, Array<{pair:RouteCandidatePair; trip:Trip; spans:ReturnType<typeof buildLegSpans>; available:number; protectedSeats:number}>>();
    const intervals = new Map<string, ReturnType<typeof buildLegSpans>>();
    let offset = 0;
    // Bound work for a public search while allowing full first pages to be skipped.
    while (groups.size < settings.searchTripLimit && offset < MATCHING.searchScanLimit) {
      const pairs = await this.candidates.findCandidates(input, pickupRadius, dropoffRadius, windowStart, windowEnd, offset, undefined, passengerId);
      if (!pairs.length) break;
      offset += pairs.length;
      const ids = [...new Set(pairs.map(pair => pair.tripId))];
      const [trips, legs, occupied, priority] = await Promise.all([
      this.dataSource.getRepository(Trip).find({ where: { id: In(ids), status: TripStatus.PUBLISHED }, relations: ['stops','pricing','vehicle','vehicle.driverProfile','driver'] }),
      this.dataSource.getRepository(TripLeg).find({ where: { tripId: In(ids) }, order: { sequenceOrder: 'ASC' } }),
      this.dataSource.query(`SELECT s.trip_id,s.trip_leg_id,s.start_fraction,s.end_fraction,s.seats_booked
        FROM booking_segments s JOIN bookings b ON b.id=s.booking_id AND b.trip_id=s.trip_id
        WHERE s.trip_id=ANY($1::uuid[]) AND b.status='CONFIRMED'`, [ids]),
      readRecurringPriority(this.dataSource,ids),
      ]);
      const byTrip = new Map(trips.map(trip => [trip.id, trip]));
      for (const pair of pairs) {
      const group=groups.get(pair.tripId)??[];
      if (group.length>=MATCHING.searchPairLimit || (!group.length && groups.size>=settings.searchTripLimit)) continue;
      const trip = byTrip.get(pair.tripId);
      if (!trip) continue;
      const tripLegs = legs.filter(leg => leg.tripId === pair.tripId);
      const spans = buildLegSpans(pair.pickup, pair.dropoff, tripLegs);
      const confirmed = occupied.filter((row: any) => row.trip_id === pair.tripId).map((row: any) => ({
        tripLegId: row.trip_leg_id, startFraction: row.start_fraction, endFraction: row.end_fraction, seatsBooked: Number(row.seats_booked),
      }));
       const available = availableWithPriority(trip.totalSeatsOffered,spans,confirmed,priority.get(trip.id)?.rights??[],passengerId);
      if (available < (input.seatsNeeded ?? 1)) continue;
      group.push({pair,trip,spans,available,protectedSeats:minimumAvailableSeats(trip.totalSeatsOffered,spans,confirmed)-available});
      groups.set(pair.tripId,group);
      }
      if (pairs.length < MATCHING.pageSize) break;
    }
    const route=this.walking?.session();
    const ranked=await Promise.all([...groups.values()].map(group=>rankWalkingPairs(group,input.origin,input.destination,route)));
    for (const choices of ranked) {
      const best=choices[0];
      if(!best) continue;
      const {pair,trip,spans,available,protectedSeats,pickupWalk,dropoffWalk}=best;
      const startStop = Number(pair.pickup.fraction) === 0
        ? trip.stops?.find(stop => stop.sequenceOrder === pair.pickup.sequenceOrder)
        : undefined;
      intervals.set(pair.tripId, spans);
      result.push({ pickupWalk,dropoffWalk, trip, nearestPickupDistanceKm: pair.pickup.distanceMeters / 1000,
        nearestDropoffDistanceKm: pair.dropoff.distanceMeters / 1000,
        nearestPickupLabel: pair.pickup.meetingLabel || startStop?.stopName?.trim() || startStop?.stopAddress?.trim() || 'Điểm đón trên tuyến',
        isBestMatch: pair.pickup.distanceMeters <= settings.bestMatchRadiusMeters && pair.dropoff.distanceMeters <= settings.bestMatchRadiusMeters,
        pickupTripLegId: pair.pickup.tripLegId, pickupFraction: pair.pickup.fraction,
        pickupLatitude: pair.pickup.latitude, pickupLongitude: pair.pickup.longitude,
        plannedPickupTime: pair.pickup.plannedAt,
        dropoffTripLegId: pair.dropoff.tripLegId, dropoffFraction: pair.dropoff.fraction,
        dropoffLatitude: pair.dropoff.latitude, dropoffLongitude: pair.dropoff.longitude,
        plannedDropoffTime: pair.dropoff.plannedAt, availableSeatsOnSegment: available, protectedSeatsOnSegment:protectedSeats });
    }
    await attachRecurringTripTags(this.dataSource,result.map(row=>row.trip));
    if (passengerId) {
      await attachSearchFares(this.dataSource, result, intervals, input.seatsNeeded ?? 1,
        settings.repeatPassengerDiscountMaxPercent, passengerId, settings.bookingPickupSurchargeVnd);
    }
    return result;
  }
}
