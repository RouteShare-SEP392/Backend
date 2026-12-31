import { BookingPointPolicy } from '../../trips/enums/booking-point-policy.enum';
import { withMeetingPolicy } from '../../trips/services/publication/meeting-policy';
import { HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { RedisService } from '../../../core/redis/redis.service';
import { CreateTripInput } from '../../trips/dto/create-trip.input';
import type { PreparedTrip } from '../../trips/services/publication/trip-publication.service';
import { TripsService } from '../../trips/services/trips.service';
import { DriversService } from '../../drivers/services/drivers.service';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { GeocodingService } from '../../maps/services/geocoding.service';
import type { PlaceResult } from '../../maps/dto/place-result.dto';
import { LuggageCapacity } from '../../trips/enums/luggage-capacity.enum';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';
import type { PublicationPatch } from './assistant-interpretation.client';
import { TripBaselineService } from '../../maps/services/trip-baseline.service';
import type { TripStopInput } from '../../trips/dto/trip-stop.input';

const fields = {
  'diem di': 'Điểm đi', 'diem den': 'Điểm đến', gio: 'Giờ', xe: 'Xe',
  policy: 'Hình thức đón trả', ghe: 'Ghế', gia: 'Giá', duyet: 'Duyệt', 'ghi chu': 'Ghi chú', 'hanh ly': 'Hành lý',
} as const;
const luggageChoices = new Map([
  ['khong', LuggageCapacity.NO_LUGGAGE], ['nho', LuggageCapacity.SMALL],
  ['vua', LuggageCapacity.MEDIUM], ['lon', LuggageCapacity.LARGE],
]);
type Field = keyof typeof fields;
type PlaceField = 'diem di' | 'diem den';
export interface PublicationDraft {
  waypoints?: TripStopInput[];
  values: Partial<Record<Field, string>>;
  choices?: { id: string; field: PlaceField; options: PlaceResult[] };
  places?: Partial<Record<PlaceField, PlaceResult>>;
}
const normalize = (text: string) => text.toLowerCase().normalize('NFD')
  .replace(/\p{M}/gu, '').replace(/đ/g, 'd').trim();

@Injectable()
export class AssistantPublicationService {
  constructor(
    private readonly config: ConfigService,
    private readonly redis: RedisService,
    private readonly trips: TripsService,
    private readonly drivers: DriversService,
    private readonly geocoding: GeocodingService,
    private readonly baseline?: TripBaselineService,
  ) {}

  async collect(owner: string, draft: PublicationDraft, interpreted: PublicationPatch) {
    const updates: PublicationDraft['values'] = {
      'diem di': interpreted.origin, 'diem den': interpreted.destination,
      gio: interpreted.departure, xe: interpreted.vehicle,
      ghe: interpreted.seats?.toString(), gia: interpreted.rate?.toString(),
      policy: interpreted.meetingPolicy,
      duyet: interpreted.approval === 'MANUAL' ? 'thu cong' : interpreted.approval === 'AUTOMATIC' ? 'tu dong' : undefined,
      'hanh ly': interpreted.luggage && { NONE: 'khong', SMALL: 'nho', MEDIUM: 'vua', LARGE: 'lon' }[interpreted.luggage],
      'ghi chu': interpreted.notes,
    };
    for (const [field, value] of Object.entries(updates) as [Field, string][]) {
      if (!value) continue;
      if (draft.values[field] === value) continue;
      draft.values[field] = value;
      if (field === 'diem di' || field === 'diem den') {
        delete draft.waypoints;
        delete draft.places?.[field];
        if (draft.choices?.field === field) delete draft.choices;
      }
    }
    const vehicles = ((await this.drivers.getProfileByUserId(owner))?.vehicles ?? [])
      .filter((vehicle) => vehicle.isActive && vehicle.verificationStatus === VerificationStatus.APPROVED);
    if (!vehicles.length) return { reply: 'Bạn cần phương tiện đang hoạt động và đã được duyệt.' };
    const values = draft.values;
    const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{2}):(\d{2})$/.exec(values.gio ?? '');
    const isoLocal = local && `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}T${local[4]}:${local[5]}`;
    const departure = isoLocal && new Date(`${isoLocal}:00+07:00`);
    const validTime = departure && Number.isFinite(departure.getTime()) &&
      new Date(departure.getTime() + 7 * 3600000).toISOString().slice(0, 16) === isoLocal;
    const vehicleName = normalize(values.xe ?? '');
    const matchedVehicles = vehicles.filter((vehicle) => normalize(vehicle.model) === vehicleName ||
      normalize(vehicle.plateNumber ?? '') === vehicleName ||
      normalize(`${vehicle.model} (${vehicle.plateNumber})`) === vehicleName ||
      (vehicleName && normalize(vehicle.model) && ` ${vehicleName} `.includes(` ${normalize(vehicle.model)} `)));
    const vehicle = matchedVehicles.length === 1 ? matchedVehicles[0] : undefined;
    const seats = Number(values.ghe);
    const rate = Number(values.gia);
    const mode = normalize(values.duyet ?? '');
    const luggage = luggageChoices.get(normalize(values['hanh ly'] ?? ''));
    const missing = [
      !values['diem di'] && 'Điểm đi: địa chỉ',
      !values['diem den'] && 'Điểm đến: địa chỉ',
      !validTime && 'Ngày và giờ khởi hành',
      !vehicle && `Xe: ${vehicles.map((v) => `${v.model} (${v.plateNumber})`).join(' / ')}`,
      !(Number.isInteger(seats) && seats >= 1 && seats <= 8) && 'Ghế: số ghế trống',
      !(Number.isFinite(rate) && rate > 0) && 'Giá: số đồng/km',
      !['tu dong', 'thu cong'].includes(mode) && 'Duyệt: tự động hoặc thủ công',
      values['hanh ly'] && !luggage && 'Hành lý: không, nhỏ, vừa hoặc lớn',
    ].filter(Boolean);
    if (missing.length) return { reply: `Bạn cho mình biết thêm các mục sau nhé. Bạn có thể trả lời bằng một tin nhắn.\n${missing.join('\n')}` };

    for (const field of ['diem di', 'diem den'] as const) {
      if (draft.places?.[field]) continue;
      const options = draft.choices?.field === field ? draft.choices.options
        : await this.geocoding.searchPlaces(values[field], 5);
      if (!options.length) return { reply: `Mình chưa tìm được địa chỉ. Hãy nhập lại “${fields[field]}: địa chỉ cụ thể”.` };
      draft.choices = { id: draft.choices?.id ?? randomUUID(), field, options };
      return { reply: `Bạn chọn ${fields[field].toLowerCase()} bên dưới hoặc nhắn địa chỉ khác nhé.` };
    }
    const resolve = async (place: PlaceResult) => {
      const detail = Number.isFinite(place.latitude) && Number.isFinite(place.longitude)
        ? place : await this.geocoding.getPlaceDetail(place.placeId);
      if (!detail || !Number.isFinite(detail.latitude) || !Number.isFinite(detail.longitude)) return;
      return { stopName: detail.label, stopAddress: detail.label, latitude: detail.latitude, longitude: detail.longitude };
    };
    const [origin, destination] = await Promise.all([
      resolve(draft.places['diem di']), resolve(draft.places['diem den']),
    ]);
    if (!origin) delete draft.places['diem di'];
    if (!destination) delete draft.places['diem den'];
    if (!origin || !destination) return { reply: 'Mình chưa lấy được tọa độ. Hãy chọn lại địa chỉ.' };
    try {
      const waypoints = Array.isArray(draft.waypoints) && draft.waypoints.length ? draft.waypoints : undefined;
      const baselineRouteId = waypoints && (await this.baseline.prepare(owner, {
        origin: { latitude: origin.latitude, longitude: origin.longitude },
        destination: { latitude: destination.latitude, longitude: destination.longitude },
      })).baselineRouteId;
      const preview = await this.preview(owner, {
        bookingPointPolicy: values.policy === 'ENDPOINTS_ONLY_V1' ? BookingPointPolicy.ENDPOINTS_ONLY_V1 : BookingPointPolicy.ALONG_ROUTE_V1,
        origin, destination, vehicleId: vehicle.id, departureTime: departure,
        totalSeatsOffered: seats, costPerKm: rate, isInstantBooking: mode === 'tu dong',
        driverNotes: values['ghi chu'], luggageAllowed: luggage, baselineRouteId, waypoints,
      });
      return { reply: 'Mình đã chuẩn bị bản xem trước. Bạn kiểm tra lộ trình trước khi xác nhận nhé.', preview };
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() < 500) {
        return { reply: `${error.message} Bạn có thể sửa bằng cách nhập lại mục cần đổi.` };
      }
      throw error;
    }
  }

  private key(owner: string, id: string) {
    if (this.config.get<boolean>('ASSISTANT_CHAT_ENABLED') !== true) {
      throw new ServiceUnavailableException('Trợ lý AI hiện chưa khả dụng.');
    }
    return `assistant:publication:${owner}:${id}`;
  }

  async preview(owner: string, input: CreateTripInput) {
    const id = randomUUID();
    const key = this.key(owner, id);
    const prepared = await this.trips.prepareTripForConfirmation(owner, input);
    await this.redis.setJsonStrict(key, prepared, 600);
    return {
      bookingPointPolicy: withMeetingPolicy(input).bookingPointPolicy,
      id, route: prepared.route, departureTime: prepared.departureDate,
      estimatedArrivalTime: prepared.arrivalDate, stops: prepared.schedule.stops,
      origin: input.origin.stopName, destination: input.destination.stopName,
      originPoint: input.origin, destinationPoint: input.destination,
      vehicle: prepared.vehicle.model, seats: input.totalSeatsOffered,
      vehicleId: input.vehicleId,
      waypoints: (input.waypoints ?? []).map(stop => ({ label: stop.stopName, latitude: stop.latitude, longitude: stop.longitude })),
      costPerKm: input.costPerKm, instantBooking: input.isInstantBooking ?? false,
      notes: input.driverNotes,
      luggage: input.luggageAllowed ?? (prepared.vehicle.vehicleType === VehicleType.MOTORBIKE
        ? LuggageCapacity.SMALL : LuggageCapacity.MEDIUM),
    };
  }

  async confirm(owner: string, id: string) {
    const key = this.key(owner, id);
    // Use a separate ID namespace so a normal trip ID cannot act as a preview ID.
    const hex = createHash('sha256').update(key).digest('hex');
    const tripId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    const existing = await this.trips.findConfirmedTrip(owner, tripId);
    if (existing) return existing;
    const prepared = await this.redis.getJsonStrict<PreparedTrip>(key);
    if (!prepared) {
      const committed = await this.trips.findConfirmedTrip(owner, tripId);
      if (committed) return committed;
      throw new NotFoundException('Bản xem trước đã hết hạn. Vui lòng xem lại chuyến trước khi đăng.');
    }
    prepared.departureDate = new Date(prepared.departureDate);
    prepared.arrivalDate = new Date(prepared.arrivalDate);
    for (const stop of prepared.schedule.stops) {
      stop.plannedArrivalTime = new Date(stop.plannedArrivalTime);
      stop.plannedDepartureTime = new Date(stop.plannedDepartureTime);
    }
    return this.trips.confirmPreparedTrip(owner, tripId, prepared);
  }
}
