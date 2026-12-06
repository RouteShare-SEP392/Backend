import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PlaceResult } from '../../maps/dto/place-result.dto';
import { GeocodingService } from '../../maps/services/geocoding.service';
import { TripSearchService } from '../../trips/services/search/trip-search.service';
import { tripHorizon } from '../../trips/utils/trip-horizon';
import { StopType } from '../../trips/enums/stop-type.enum';
import { UserReviewCountsService } from '../../users/services/user-review-counts.service';
import type { AssistantDraftPatch, AssistantField } from './assistant-interpretation.client';
import type { EstimatedFareDetails } from '../../bookings/dto/estimated-fare-details.dto';

type PlaceField = 'PICKUP' | 'DESTINATION';
type ConfirmedPlace = PlaceResult & { latitude: number; longitude: number };
export interface AssistantSearchResult {
  tripId: string;
  plannedPickupTime: string;
  availableSeatsOnSegment: number;
  estimatedTotalAmount?: string;
  estimatedFareDetails?: EstimatedFareDetails;
  repeatPassengerDiscountPercent?: number;
  plannedDropoffTime?: string;
  nearestPickupLabel?: string;
  driverName?: string;
  driverRating?: number;
  driverCompletedTrips?: number;
  vehicleModel?: string;
  vehicleType?: string;
  nearestPickupDistanceKm?: number;
  routeStops?: string[];
}
export interface AssistantSearchState {
  confirmed: Partial<Record<PlaceField, ConfirmedPlace>>;
  choice?: { id: string; field: PlaceField; options: PlaceResult[] };
  resultSet?: { id: string; results: AssistantSearchResult[] };
  detailQuestion?: { resultSetId: string; pickup: boolean; time: boolean; difference: boolean };
  lastDiscussedResult?: { resultSetId: string; number: number };
  resolvedDeparture?: { text: string; epoch: number };
}
interface SearchProgress {
  reply: string;
  pendingField?: AssistantField;
  choiceId?: string;
  placeChoices?: PlaceResult[];
  results?: AssistantSearchResult[];
}

const dayMs = 86400000;
const offsetMs = 7 * 3600000;

function departureEpoch(text: string | undefined, now: number): number | undefined {
  const value = text?.trim().toLocaleLowerCase('vi');
  if (!value) return;
  const iso = /^(\d{4}-\d{2}-\d{2})t(\d{2}:\d{2})(?:\+07:00)?$/.exec(value);
  if (iso) {
    const local = `${iso[1]}T${iso[2]}`;
    const epoch = Date.parse(`${local}:00+07:00`);
    if (Number.isFinite(epoch) && new Date(epoch + offsetMs).toISOString().slice(0, 16) === local) return epoch;
    return;
  }
  const match = /^(\d{1,2})(?::(\d{2})|\s*(?:giờ|h)(\d{2})?)\s*(sáng|chiều|tối|trưa)?\s*(hôm nay|ngày mai|mai)$/.exec(value);
  if (!match) return;
  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? match[3] ?? 0);
  const period = match[4];
  if (minutes > 59 || hours > 23 || (period && (hours < 1 || hours > 12))) return;
  if (!period && !match[2] && hours <= 12) return;
  if (period === 'sáng') hours %= 12;
  else if (period) hours = hours % 12 + 12;
  return tripHorizon(now).start + (match[5] === 'hôm nay' ? 0 : dayMs) + (hours * 60 + minutes) * 60000;
}

function resolved(place: PlaceResult | null): place is ConfirmedPlace {
  return place != null && Number.isFinite(place.latitude) && Math.abs(place.latitude) <= 90
    && Number.isFinite(place.longitude) && Math.abs(place.longitude) <= 180;
}

@Injectable()
export class AssistantSearchService {
  constructor(
    private readonly geocoding: GeocodingService,
    private readonly trips: TripSearchService,
    private readonly reviewCounts: UserReviewCountsService,
  ) {}

  async select(state: AssistantSearchState, choiceId: string, placeId: string): Promise<boolean> {
    const choice = state.choice;
    const option = choice?.id === choiceId && choice.options.find(item => item.placeId === placeId);
    if (!option) return false;
    const place = resolved(option) ? option : await this.geocoding.getPlaceDetail(option.placeId);
    if (!resolved(place)) return false;
    state.confirmed[choice.field] = place;
    delete state.choice;
    return true;
  }

  async progress(owner: string, draft: AssistantDraftPatch, state: AssistantSearchState, now = Date.now()): Promise<SearchProgress> {
    const departure = state.resolvedDeparture?.text === draft.departureText
      ? state.resolvedDeparture?.epoch : departureEpoch(draft.departureText, now);
    const missing: [AssistantField, string][] = [];
    if (!draft.pickupText) missing.push(['PICKUP', 'điểm đón']);
    if (!draft.destinationText) missing.push(['DESTINATION', 'điểm đến']);
    if (!departure || departure <= now || departure >= tripHorizon(now).end) {
      missing.push(['DEPARTURE', 'ngày và giờ đi']);
    }
    if (!draft.seatsNeeded) missing.push(['SEATS', 'số ghế']);
    if (missing.length) {
      return {
        reply: `Để tìm chuyến, bạn cho mình biết ${missing.map(([, label]) => label).join(', ')} nhé.`,
        pendingField: missing[0][0],
      };
    }
    if (state.choice) return this.choices(state.choice);
    for (const field of ['PICKUP', 'DESTINATION'] as const) {
      if (state.confirmed[field]) continue;
      const text = field === 'PICKUP' ? draft.pickupText : draft.destinationText;
      const candidates = await this.geocoding.searchPlaces(text, 6);
      if (!candidates.length) return {
        reply: 'Mình chưa tìm thấy địa điểm này. Bạn có thể nhập địa chỉ cụ thể hơn không?',
        pendingField: field,
      };
      state.choice = { id: randomUUID(), field, options: candidates };
      return this.choices(state.choice);
    }
    state.resolvedDeparture = { text: draft.departureText, epoch: departure };
    const { PICKUP: origin, DESTINATION: destination } = state.confirmed;
    const point = ({ latitude, longitude }: ConfirmedPlace) => ({ latitude, longitude });
    const matches = await this.trips.search({
      origin: point(origin), destination: point(destination),
      departureTime: new Date(departure), seatsNeeded: draft.seatsNeeded,
    }, owner);
    const loadCounts = this.reviewCounts.createLoader();
    const results = await Promise.all(matches.slice(0, 10).map(async match => {
      const driver = match.trip.driver;
      const counts = driver ? await loadCounts(driver.id) : undefined;
      return {
      tripId: match.trip.id, plannedPickupTime: new Date(match.plannedPickupTime).toISOString(),
      availableSeatsOnSegment: match.availableSeatsOnSegment,
      pickupTripLegId: match.pickupTripLegId,
      pickupFraction: match.pickupFraction,
      dropoffTripLegId: match.dropoffTripLegId,
      dropoffFraction: match.dropoffFraction,
      estimatedTotalAmount: match.estimatedTotalAmount,
      estimatedFareDetails: match.estimatedFareDetails,
      repeatPassengerDiscountPercent: match.repeatPassengerDiscountPercent,
      plannedDropoffTime: match.plannedDropoffTime?.toISOString(),
      nearestPickupLabel: match.nearestPickupLabel,
      driverName: match.trip.driver?.fullName,
      driverRating: counts?.driver ? Number(driver?.ratingAsDriver) : undefined,
      driverCompletedTrips: counts?.completedTrips,
      vehicleModel: match.trip.vehicle?.model,
      vehicleType: match.trip.vehicle?.vehicleType,
      nearestPickupDistanceKm: match.nearestPickupDistanceKm,
      routeStops: match.trip.stops?.filter(stop => stop.stopType === StopType.INTERMEDIATE_STOP)
        .sort((a, b) => a.sequenceOrder - b.sequenceOrder)
        .map(stop => stop.stopName?.trim() || stop.stopAddress?.trim())
        .filter(Boolean),
      };
    }));
    state.resultSet = { id: randomUUID(), results };
    return { reply: results.length ? 'Đây là các chuyến phù hợp.' : 'Chưa có chuyến phù hợp. Bạn có thể sửa tiêu chí.', results };
  }

  private choices(choice: NonNullable<AssistantSearchState['choice']>): SearchProgress {
    const label = choice.field === 'PICKUP' ? 'điểm đón' : 'điểm đến';
    return { reply: `Bạn chọn ${label} nào?`, pendingField: choice.field, choiceId: choice.id, placeChoices: choice.options };
  }
}
