import { MATCHING } from '../../../core/route-matching.config';
import { WalkingService } from '../../maps/services/walking.service';
import { rankWalkingPairs } from '../../trips/services/search/walking-pairs';
import { BookingPointPolicy } from '../../trips/enums/booking-point-policy.enum';
import { BookingMeetingLabelsService } from './booking-meeting-labels.service';
import { assertPassengerScheduleAvailable } from "./passenger-schedule";
import { availableWithPriority } from '../../trips/engines/recurring-priority.engine';
import { readRecurringPriority } from '../../trips/services/recurring/recurring-priority-data';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RouteCandidatePair, TripRouteCandidatesService } from '../../trips/services/search/trip-route-candidates.service';
import { SettingsService } from '../../settings/services/settings.service';
import { BookingPreviewInput } from '../dto/booking-preview.input';
import { BookingPreviewDto } from '../dto/booking-preview.dto';
import { Trip } from '../../trips/entities/trip.entity';
import { TripStatus } from '../../trips/enums/trip-status.enum';
import { buildLegSpans, minimumAvailableSeats } from '../engines/seat-capacity.engine';
import { estimateBookingFare } from '../engines/estimated-fare.engine';
import { encodePolyline } from '../../maps/utils/polyline';
import { estimateFareDetails } from '../engines/repeat-passenger-discount.engine';
import { readRepeatPassengerRate } from './repeat-passenger-rate';
import { projectSavedPositions, resolvePublishedStop } from '../../trips/services/search/trip-route-position-query';
import { BookingWalletQuoteService } from './booking-wallet-quote.service';

@Injectable()
export class BookingPreviewService {
  constructor(private readonly db: DataSource, private readonly candidates: TripRouteCandidatesService,
    private readonly settings: SettingsService,
    private readonly walletQuotes?: BookingWalletQuoteService,
    private readonly meetingLabels?: BookingMeetingLabelsService, private readonly walking?:WalkingService) {}

  async preview(passengerId: string, input: BookingPreviewInput): Promise<BookingPreviewDto> {
    if (!Number.isInteger(input.seatsBooked) || input.seatsBooked < 1 || input.seatsBooked > 4 ||
      !input.pickupLabel?.trim() || !input.dropoffLabel?.trim())
      throw new BadRequestException('Thông tin xem trước đặt chỗ không hợp lệ.');
    const trip = await this.db.getRepository(Trip).findOne({where: {id: input.tripId}});
    if (!trip || trip.status !== TripStatus.PUBLISHED) throw new NotFoundException('Không tìm thấy chuyến đi đang mở đặt chỗ.');
    if (trip.driverId === passengerId) throw new BadRequestException('Bạn không thể đặt chỗ trên chuyến của mình.');
    const settings = await this.settings.getAppSettings();
    const radius = settings.maxSearchRadiusMeters;
    const passage = input.searchPassage;
    let pairs: RouteCandidatePair[];
    if (passage) {
      const pickupRequest = { ...input.pickup, key: 'pickup', legId: passage.pickupTripLegId, hint: passage.pickupFraction };
      const dropoffRequest = { ...input.dropoff, key: 'dropoff', legId: passage.dropoffTripLegId, hint: passage.dropoffFraction };
      const published = trip.bookingPointPolicy === BookingPointPolicy.PUBLISHED_STOPS_V1;
      const positions = published ? null : await projectSavedPositions(
        this.db.manager, trip.id, [pickupRequest, dropoffRequest], radius,
      );
      const pickup = published
        ? await resolvePublishedStop(this.db.manager, trip.id, pickupRequest, 'pickup', radius)
        : positions?.get('pickup');
      const dropoff = published
        ? await resolvePublishedStop(this.db.manager, trip.id, dropoffRequest, 'dropoff', radius)
        : positions?.get('dropoff');
      if (!pickup || !dropoff || Number(pickup.fraction) !== Number(passage.pickupFraction) ||
          Number(dropoff.fraction) !== Number(passage.dropoffFraction) || pickup.plannedAt >= dropoff.plannedAt ||
          pickup.sequenceOrder > dropoff.sequenceOrder ||
          (pickup.sequenceOrder === dropoff.sequenceOrder && Number(pickup.fraction) >= Number(dropoff.fraction))) {
        throw new ConflictException('Chặng đã chọn không còn khớp. Vui lòng tìm lại chuyến.');
      }
      pairs = [{ tripId: trip.id, pickup, dropoff }];
    } else {
      pairs = await this.candidates.findForTripCandidates(trip.id,input.pickup,input.dropoff,radius);
    }
    if (!pairs.length) throw new BadRequestException('Điểm đón hoặc trả không khớp tuyến chuyến đi.');
    const [{now}] = await this.db.query('SELECT clock_timestamp() AS now');
    const legRows: Array<{id: string; sequence_order: number; distance_meters: number; cost_per_km: string}> =
      await this.db.query('SELECT id,sequence_order,distance_meters,cost_per_km FROM trip_legs WHERE trip_id=$1 ORDER BY sequence_order', [trip.id]);
    const occupiedRows: Array<{trip_leg_id: string; start_fraction: string; end_fraction: string; seats_booked: number}> =
      await this.db.query(`SELECT s.trip_leg_id,s.start_fraction,s.end_fraction,s.seats_booked
        FROM booking_segments s JOIN bookings b ON b.id=s.booking_id
        WHERE s.trip_id=$1 AND b.status='CONFIRMED'`, [trip.id]);
    const confirmed = occupiedRows.map(row => ({tripLegId: row.trip_leg_id, startFraction: row.start_fraction,
      endFraction: row.end_fraction, seatsBooked: Number(row.seats_booked)}));
    const rights=(await readRecurringPriority(this.db,[trip.id])).get(trip.id)?.rights??[];
    let pair:RouteCandidatePair|undefined;
    let spans:ReturnType<typeof buildLegSpans>=[];
    let available=0;
    let future=false;
    const eligible:Array<{pair:RouteCandidatePair;spans:typeof spans;available:number}>=[];
    for(let offset=0;offset<MATCHING.searchScanLimit;offset+=MATCHING.pageSize) {
      if(offset) pairs=await this.candidates.findForTripCandidates(trip.id,input.pickup,input.dropoff,radius,offset);
      for(const candidate of pairs) {
        if(candidate.pickup.plannedAt<=new Date(now)) continue;
        future=true;
        const selected=buildLegSpans(candidate.pickup,candidate.dropoff,legRows.map(row=>({id:row.id,sequenceOrder:Number(row.sequence_order)})));
        if (!selected.length) continue;
        const seats=availableWithPriority(trip.totalSeatsOffered,selected,confirmed,rights,passengerId);
        if(seats>=input.seatsBooked) {eligible.push({pair:candidate,spans:selected,available:seats});if(eligible.length>=MATCHING.searchPairLimit)break;}
      }
      if(eligible.length || pairs.length<MATCHING.pageSize) break;
    }
    const ranked=await rankWalkingPairs(eligible,input.pickup,input.dropoff,this.walking?.session());
    const best=ranked[0];
    if(best) ({pair,spans,available}=best);
    if(!pair) throw new ConflictException(future?'Không còn đủ ghế trên toàn bộ chặng đã chọn.':'Đã qua thời gian đón dự kiến.');
    await assertPassengerScheduleAvailable(this.db, passengerId, trip.id, pair.pickup.plannedAt, pair.dropoff.plannedAt);
    const fareSpans = spans.map(span => {
      const row = legRows.find(leg => leg.id === span.tripLegId);
      if (!row) throw new BadRequestException('Chặng đã chọn không hợp lệ.');
      return {...span, distanceMeters: Number(row.distance_meters), costPerKm: row.cost_per_km};
    });
    const baseEstimate = await estimateBookingFare(this.db.manager, fareSpans, confirmed, input.seatsBooked);
    const repeatPassengerDiscountPercent = await readRepeatPassengerRate(
      this.db.manager, trip, passengerId, settings.repeatPassengerDiscountMaxPercent,
    );
    const fee = trip.platformFeePercentSnapshot ?? "10";
    const pickupSurchargeVnd = trip.journeyFarePolicyVersion === 2 ? settings.bookingPickupSurchargeVnd : 0;
    const fare = estimateFareDetails(baseEstimate, repeatPassengerDiscountPercent, fee, pickupSurchargeVnd);
    const walletQuote = await this.walletQuotes?.quote(this.db.manager, {
      passengerId,
      tripId: trip.id,
      now: new Date(now),
      pickupAt: pair.pickup.plannedAt,
      dropoffAt: pair.dropoff.plannedAt,
      spans: fareSpans,
      seats: input.seatsBooked,
      discountPercent: repeatPassengerDiscountPercent,
      feePercent: fee,
      pickupSurchargeVnd,
    });
    const geometryRows: Array<{geometry: {coordinates: number[][]}; distance_meters: number; pricing_distance_meters?: number}> = await this.db.query(`
      SELECT ST_AsGeoJSON(segment.line)::json AS geometry,
        ST_Length(segment.line::geography) AS distance_meters,
        l.distance_meters * ST_Length(segment.line::geography) /
          NULLIF(ST_Length(r.geometry::geography), 0) AS pricing_distance_meters
      FROM jsonb_to_recordset($2::jsonb) AS s(trip_leg_id uuid,start_fraction double precision,end_fraction double precision)
      JOIN trip_legs l ON l.id=s.trip_leg_id AND l.trip_id=$1
      JOIN trip_route_legs r ON r.id=l.route_leg_id AND r.trip_id=l.trip_id
      CROSS JOIN LATERAL (SELECT ST_LineSubstring(r.geometry,s.start_fraction,s.end_fraction) AS line) segment
      ORDER BY l.sequence_order`, [trip.id, JSON.stringify(spans.map(span => ({
        trip_leg_id: span.tripLegId, start_fraction: Number(span.startFraction), end_fraction: Number(span.endFraction),
      })))]);
    const points = geometryRows.flatMap(row => row.geometry.coordinates.map(([longitude, latitude]) => ({latitude, longitude})))
      .filter((point, index, all) => !index || point.latitude !== all[index-1].latitude || point.longitude !== all[index-1].longitude);
    const segmentPolyline = geometryRows.length === spans.length && points.length > 1 ? encodePolyline(points) : null;
    const distanceMeters = geometryRows.reduce((total, row) => total + row.distance_meters, 0);
    const segmentDistanceMeters = segmentPolyline && Number.isFinite(distanceMeters) && distanceMeters > 0
      ? distanceMeters : null;
    const pricingDistance = geometryRows.reduce((sum, row) => sum + Number(row.pricing_distance_meters ?? NaN), 0);
    const rates = new Set(fareSpans.map(span => span.costPerKm));
    const published = trip.bookingPointPolicy === BookingPointPolicy.PUBLISHED_STOPS_V1;
    const meetingLabels = published
      ? { pickupMeetingLabel: pair.pickup.meetingLabel, dropoffMeetingLabel: pair.dropoff.meetingLabel }
      : await this.meetingLabels?.resolve(pair.pickup, pair.dropoff);
    const stopOptions = published
      ? (await this.candidates.findForTripCandidates(trip.id, input.pickup, input.dropoff, radius))
        .flatMap(({ pickup, dropoff }) => {
          if (!pickup.stopId || !dropoff.stopId || pickup.plannedAt <= new Date(now)) return [];
          const optionSpans = buildLegSpans(pickup, dropoff, legRows.map(
            row => ({ id: row.id, sequenceOrder: Number(row.sequence_order) }),
          ));
          if (!optionSpans.length) return [];
          const seats = availableWithPriority(trip.totalSeatsOffered, optionSpans, confirmed, rights, passengerId);
          if (seats < input.seatsBooked) return [];
          return [{
            pickupStopId: pickup.stopId, dropoffStopId: dropoff.stopId,
            pickupTripLegId: pickup.tripLegId, dropoffTripLegId: dropoff.tripLegId,
            pickupFraction: pickup.fraction, dropoffFraction: dropoff.fraction,
            pickupMeetingLabel: pickup.meetingLabel || 'Điểm đón',
            dropoffMeetingLabel: dropoff.meetingLabel || 'Điểm trả',
            plannedPickupTime: pickup.plannedAt, plannedDropoffTime: dropoff.plannedAt,
            availableSeatsOnSegment: seats,
          }];
        }).slice(0, 10)
      : undefined;
    return {...meetingLabels, pickupWalk:best?.pickupWalk, dropoffWalk:best?.dropoffWalk, stopOptions, pickupStopId: pair.pickup.stopId,
      dropoffStopId: pair.dropoff.stopId, pickupStopArrivalTime: pair.pickup.arrivalAt, walletQuote, segmentPolyline, segmentDistanceMeters, tripId: trip.id, pickupLabel: input.pickupLabel.trim(), dropoffLabel: input.dropoffLabel.trim(),
      requestedPickupLatitude: input.pickup.latitude, requestedPickupLongitude: input.pickup.longitude,
      requestedDropoffLatitude: input.dropoff.latitude, requestedDropoffLongitude: input.dropoff.longitude,
      pickupTripLegId: pair.pickup.tripLegId, pickupFraction: pair.pickup.fraction,
      pickupLatitude: pair.pickup.latitude, pickupLongitude: pair.pickup.longitude,
      plannedPickupTime: pair.pickup.plannedAt, dropoffTripLegId: pair.dropoff.tripLegId,
      dropoffFraction: pair.dropoff.fraction, dropoffLatitude: pair.dropoff.latitude,
      dropoffLongitude: pair.dropoff.longitude, plannedDropoffTime: pair.dropoff.plannedAt,
      availableSeatsOnSegment: available, protectedSeatsOnSegment:minimumAvailableSeats(trip.totalSeatsOffered,spans,confirmed)-available, seatsBooked: input.seatsBooked, ...fare,
      estimatedFareDetails: {
        ...fare.estimatedFareDetails,
        distanceMeters: geometryRows.length === spans.length && Number.isFinite(pricingDistance) && pricingDistance > 0 ? pricingDistance : undefined,
        costPerKm: rates.size === 1 ? fareSpans[0].costPerKm : undefined,
      }};
  }
}
