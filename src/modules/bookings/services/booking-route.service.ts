import { BookingPointPolicy, usesFixedStops } from '../../trips/enums/booking-point-policy.enum';
import { projectSavedPositions, resolvePublishedStop } from "../../trips/services/search/trip-route-position-query";
import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { LatLngInput } from '../../maps/dto/lat-lng.input';
import { SettingsService } from '../../settings/services/settings.service';
import { LegSpan, buildLegSpans } from '../engines/seat-capacity.engine';
import { RouteCandidatePosition } from '../../trips/services/search/trip-route-candidates.service';

export interface SelectedBookingRoute {
  tripId: string;
  pickup: LatLngInput;
  dropoff: LatLngInput;
  pickupTripLegId: string;
  pickupFraction: string;
  dropoffTripLegId: string;
  dropoffFraction: string;
}

@Injectable()
export class BookingRouteService {
  constructor(private readonly settings: SettingsService) {}

  async resolve(input: SelectedBookingRoute, manager: EntityManager, policy?: BookingPointPolicy | null): Promise<{
    pickup: RouteCandidatePosition & { stopId?: string; meetingLabel?: string };
    dropoff: RouteCandidatePosition & { stopId?: string; meetingLabel?: string }; spans: LegSpan[];
  }> {
    const radius = (await this.settings.getAppSettings(manager)).maxSearchRadiusMeters;
    const pickupRequest = { key: 'pickup', legId: input.pickupTripLegId, hint: input.pickupFraction, ...input.pickup };
    const dropoffRequest = { key: 'dropoff', legId: input.dropoffTripLegId, hint: input.dropoffFraction, ...input.dropoff };
    const published = usesFixedStops(policy);
    const endpointsOnly = policy === BookingPointPolicy.ENDPOINTS_ONLY_V1;
    const positions = published ? null : await projectSavedPositions(
      manager, input.tripId, [pickupRequest, dropoffRequest], radius,
    );
    const pickup = published
      ? await resolvePublishedStop(manager, input.tripId, pickupRequest, 'pickup', radius, endpointsOnly)
      : positions?.get('pickup');
    const dropoff = published
      ? await resolvePublishedStop(manager, input.tripId, dropoffRequest, 'dropoff', radius, endpointsOnly)
      : positions?.get('dropoff');
    if(!pickup || !dropoff) throw new BadRequestException('Điểm đón hoặc trả không còn khớp tuyến đã chọn.');
    const legs: Array<{id: string; sequence_order: number}> = await manager.query(
      'SELECT id,sequence_order FROM trip_legs WHERE trip_id=$1 ORDER BY sequence_order', [input.tripId]);
    const spans = buildLegSpans(pickup, dropoff, legs.map(l => ({id: l.id, sequenceOrder: Number(l.sequence_order)})));
    if (!spans.length || pickup.plannedAt >= dropoff.plannedAt) throw new BadRequestException('Thời gian đón phải trước thời gian trả.');
    return {pickup, dropoff, spans};
  }

}
