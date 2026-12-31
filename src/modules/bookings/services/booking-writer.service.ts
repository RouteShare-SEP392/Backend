import { openBookingChat } from '../../chat/services/booking-chat-lifecycle';
import { assertAccountOpen, assertTripAcceptsPassengers } from '../../account-locks/account-lock-gate';
import { assertConductAllowed } from '../../conduct/conduct-gate';
import { assertPassengerScheduleAvailable } from "./passenger-schedule";
import { assertRecurringBookingAuthority, finalizeRecurringBookingAuthority, sameRecurringSpans } from './recurring/recurring-booking-authority';
import { BookingRejectionReason } from '../enums/booking-rejection-reason.enum';
import { availableWithPriority } from '../../trips/engines/recurring-priority.engine';
import { readRecurringPriority, lockRecurringTripFence, lockPassengerSchedule, consumeConfirmedRecurringRights } from '../../trips/services/recurring/recurring-priority-data';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import { Trip } from '../../trips/entities/trip.entity';
import { TripStatus } from '../../trips/enums/trip-status.enum';
import { Booking } from '../entities/booking.entity';
import { BookingSegment } from '../entities/booking-segment.entity';
import { BookingStatus } from '../enums/booking-status.enum';
import { BOOKING_EVENTS } from '../events/booking-event.constants';
import { CreateBookingInput } from '../dto/create-booking.input';
import { BookingNotificationWork } from '../events/booking-notification-work';
import { estimateBookingFare } from '../engines/estimated-fare.engine';
import { estimateFareDetails } from '../engines/repeat-passenger-discount.engine';
import { readRepeatPassengerRate } from './repeat-passenger-rate';
import { SettingsService } from '../../settings/services/settings.service';
import { minimumAvailableSeats } from '../engines/seat-capacity.engine';
import { BookingRouteService } from './booking-route.service';
import { PendingCapacityService } from './pending-capacity.service';
import { BookingNotificationService } from '../../notifications/services/booking-notification.service';
import { CreatedNotification } from '../../notifications/services/notification-delivery.service';
import { bookingFingerprint, matchBookingRequest, confirmedSegments, fareSpans as loadFareSpans, capacityRejectionWork } from './booking-write-data';
import { BookingWalletQuoteService } from './booking-wallet-quote.service';
import { BookingWalletHoldService } from '../../wallets/services/accounts/booking-wallet-hold.service';
export interface BookingWriteResult { booking: Booking; notices: CreatedNotification[] }
export type BookingWriteAuthority = {kind:'ORDINARY'} | {kind:'RECURRING';enrollmentOccurrenceId:string;actorId?:string|null};
@Injectable()
export class BookingWriterService {
  constructor(private readonly routes: BookingRouteService, private readonly notifications: BookingNotificationService,
    private readonly pendingCapacity: PendingCapacityService,
    private readonly settings: SettingsService,
    private readonly walletQuotes?: BookingWalletQuoteService,
    private readonly walletHolds?: BookingWalletHoldService) {}
  async create(manager: EntityManager, passengerId: string, input: CreateBookingInput, authority: BookingWriteAuthority,
    labels?: { pickupMeetingLabel: string | null; dropoffMeetingLabel: string | null },
  ): Promise<BookingWriteResult> {
    if (!(input.acceptedPickupTime instanceof Date) || !Number.isFinite(input.acceptedPickupTime.getTime()) ||
      !Number.isInteger(input.seatsBooked) || input.seatsBooked<1 || input.seatsBooked>4 || !input.pickupLabel?.trim() || !input.dropoffLabel?.trim())
      throw new BadRequestException('Thông tin đặt chỗ không hợp lệ.');
    const fingerprint = bookingFingerprint(input);
        await lockRecurringTripFence(manager,input.tripId);
        const trip = await manager.getRepository(Trip).findOne({
          where: { id: input.tripId },
          lock: { mode: "pessimistic_write" },
        });
        if (!trip || trip.status !== TripStatus.PUBLISHED)
          throw new NotFoundException(
            "Không tìm thấy chuyến đi đang mở đặt chỗ.",
          );
        await lockPassengerSchedule(manager,passengerId);
        // Another request may have committed the same key while this one waited for the trip lock.
        const committed = await manager.getRepository(Booking).findOne({
          where: { passengerId, clientRequestId: input.clientRequestId },
        });
        if (committed)
          return {
            booking: matchBookingRequest(committed, fingerprint),
            notices: [],
          };
        await assertAccountOpen(manager, passengerId);
        await assertTripAcceptsPassengers(manager, trip.driverId);
        await assertConductAllowed(manager, passengerId, 'PASSENGER');
        if (trip.driverId === passengerId)
          throw new BadRequestException(
            "Bạn không thể đặt chỗ trên chuyến của mình.",
          );
        const [{ now }] = await manager.query(
          "SELECT clock_timestamp() AS now",
        );
        const route = await this.routes.resolve(
          { ...input, tripId: trip.id },
          manager,
          trip.bookingPointPolicy,
        );
        if (authority.kind === 'ORDINARY' && (
          Number(route.pickup.fraction) !== Number(input.pickupFraction) ||
          Number(route.dropoff.fraction) !== Number(input.dropoffFraction)
        )) {
          throw new ConflictException('Điểm hẹn đã thay đổi. Vui lòng xem và xác nhận lại chặng đi.');
        }
        // Both times originate from the saved schedule; tolerate only millisecond
        // projection/serialization rounding, never search time or live GPS ETA.
        if (
          Math.abs(
            route.pickup.plannedAt.getTime() -
              input.acceptedPickupTime.getTime(),
          ) > 1
        )
          throw new ConflictException(
            "Giờ đón đã thay đổi. Vui lòng xem lại chặng đi và xác nhận giờ đón mới.",
          );
        if (route.pickup.plannedAt <= new Date(now) || input.acceptedPickupTime <= new Date(now))
          throw new ConflictException("Đã qua thời gian đón dự kiến.");
        const confirmed = await confirmedSegments(manager, trip.id);
        const rights=(await readRecurringPriority(manager,[trip.id])).get(trip.id)?.rights??[];
        if (
          availableWithPriority(trip.totalSeatsOffered,route.spans,confirmed,rights,passengerId) < input.seatsBooked
        )
          throw new ConflictException(
            "Không còn đủ ghế trên toàn bộ chặng đã chọn.",
          );
        const fareSpans = await loadFareSpans(manager, route.spans);
        if(authority.kind==='RECURRING') await assertRecurringBookingAuthority(manager,authority.enrollmentOccurrenceId,passengerId,trip,
          route.spans,input.seatsBooked,route.pickup.plannedAt,String(Math.max(...fareSpans.map(span=>Number(span.costPerKm)))));
        const originalEstimate = await estimateBookingFare(
          manager,
          fareSpans,
          confirmed,
          input.seatsBooked,
        );
        const { repeatPassengerDiscountMaxPercent, chatMessageRetentionDays, bookingPickupSurchargeVnd } = await this.settings.getAppSettings(manager);
        const discountRate = await readRepeatPassengerRate(manager, trip, passengerId, repeatPassengerDiscountMaxPercent);
        if (authority.kind !== 'RECURRING' && discountRate !== (input.acceptedRepeatPassengerDiscountPercent ?? 0)) {
          throw new ConflictException('Ưu đãi đã thay đổi. Vui lòng kiểm tra giá và xác nhận lại.');
        }
        const pickupSurchargeVnd = authority.kind === 'ORDINARY' && trip.journeyFarePolicyVersion === 2
          ? bookingPickupSurchargeVnd ?? 0
          : 0;
        if (pickupSurchargeVnd !== (input.acceptedPickupSurchargeVnd ?? 0)) {
          throw new ConflictException('Phụ phí đón khách đã thay đổi. Vui lòng xem lại báo giá.');
        }
        const { estimatedTotalAmount: estimate, estimatedFareDetails } = estimateFareDetails(
          originalEstimate, discountRate, trip.platformFeePercentSnapshot ?? '10', pickupSurchargeVnd,
        );
        if (input.acceptedEstimatedTotalVnd != null && input.acceptedEstimatedTotalVnd !== Number(estimate)) {
          throw new ConflictException('Tổng dự kiến đã thay đổi. Vui lòng xem lại và xác nhận giá mới.');
        }
        let walletMaximum: bigint | undefined;
        if (input.walletQuoteReference) {
          const quote = authority.kind === 'ORDINARY' && await this.walletQuotes?.quote(manager, {
            passengerId,
            tripId: trip.id,
            now: new Date(now),
            pickupAt: route.pickup.plannedAt,
            dropoffAt: route.dropoff.plannedAt,
            spans: fareSpans,
            seats: input.seatsBooked,
            discountPercent: discountRate,
            feePercent: trip.platformFeePercentSnapshot ?? '10',
            pickupSurchargeVnd,
          });
          if (!quote || quote.reference !== input.walletQuoteReference || !this.walletHolds) {
            throw new ConflictException('Báo giá ví đã thay đổi. Vui lòng xem lại trước khi đặt chỗ.');
          }
          walletMaximum = BigInt(quote.maximumVnd);
          const [wallet] = await manager.query(
            'SELECT available_vnd FROM driver_wallets WHERE driver_id = $1 FOR UPDATE',
            [passengerId],
          );
          const shortfall = walletMaximum - BigInt(wallet?.available_vnd ?? 0);
          if (!wallet || shortfall > 0n) {
            throw new ConflictException({
              message: 'Số dư ví không đủ để tạm giữ cho chuyến đi.',
              code: 'BOOKING_WALLET_INSUFFICIENT_FUNDS',
              shortfallVnd: shortfall.toString(),
            });
          }
        }
        await assertPassengerScheduleAvailable(manager, passengerId, trip.id, route.pickup.plannedAt, route.dropoff.plannedAt);
        const status = authority.kind==='RECURRING' || trip.isInstantBooking
          ? BookingStatus.CONFIRMED
          : BookingStatus.PENDING;
        const booking = manager.getRepository(Booking).create({
          clientRequestId: input.clientRequestId,
          requestFingerprint: fingerprint,
          transitionVersion: 1,
          bookingCode: `RS${randomBytes(6).toString("hex").toUpperCase()}`,
          tripId: trip.id,
          passengerId,
          pickupTripLegId: route.pickup.tripLegId,
          pickupStopId: route.pickup.stopId ?? null,
          pickupFraction: route.pickup.fraction,
          pickupLocation: {
            type: "Point",
            coordinates: [route.pickup.longitude, route.pickup.latitude],
          },
          pickupLabel: input.pickupLabel.trim(),
          pickupMeetingLabel: route.pickup.meetingLabel ?? (labels &&
            Math.abs(route.pickup.latitude - input.pickup.latitude) <= 1e-7 &&
            Math.abs(route.pickup.longitude - input.pickup.longitude) <= 1e-7
            ? labels.pickupMeetingLabel : null),
          plannedPickupTime: input.acceptedPickupTime,
          originalAcceptedPickupTime: input.acceptedPickupTime,
          dropoffTripLegId: route.dropoff.tripLegId,
          dropoffStopId: route.dropoff.stopId ?? null,
          dropoffFraction: route.dropoff.fraction,
          dropoffLocation: {
            type: "Point",
            coordinates: [route.dropoff.longitude, route.dropoff.latitude],
          },
          dropoffLabel: input.dropoffLabel.trim(),
          dropoffMeetingLabel: route.dropoff.meetingLabel ?? (labels &&
            Math.abs(route.dropoff.latitude - input.dropoff.latitude) <= 1e-7 &&
            Math.abs(route.dropoff.longitude - input.dropoff.longitude) <= 1e-7
            ? labels.dropoffMeetingLabel : null),
          plannedDropoffTime: route.dropoff.plannedAt,
          seatsBooked: input.seatsBooked,
          status,
          estimatedTotalAmount: estimate,
          estimatedFareDetails,
          roundPayableToUnits: true,
          pickupSurchargeVnd,
          discountPercent: String(discountRate),
          discountSource: discountRate > 0 ? 'WISHLIST' : 'NONE',
          expiresAt:
            status === BookingStatus.PENDING ? input.acceptedPickupTime : null,
          confirmedAt:
            status === BookingStatus.CONFIRMED ? new Date(now) : null,
        });
        await manager.getRepository(Booking).save(booking);
        if (walletMaximum !== undefined) {
          await this.walletHolds!.reserve(manager, booking.id, passengerId, walletMaximum);
        }
        await manager.getRepository(BookingSegment).save(
          route.spans.map((span) =>
            manager.getRepository(BookingSegment).create({
              bookingId: booking.id,
              tripId: trip.id,
              tripLegId: span.tripLegId,
              startFraction: span.startFraction,
              endFraction: span.endFraction,
              seatsBooked: input.seatsBooked,
            }),
          ),
        );
        if(status===BookingStatus.CONFIRMED) {
          await openBookingChat(manager, booking.id, new Date(now), chatMessageRetentionDays);
          if(authority.kind==='RECURRING') await finalizeRecurringBookingAuthority(manager,authority.enrollmentOccurrenceId,booking.id);
          else await consumeConfirmedRecurringRights(manager,booking.id);
        }
        const work: BookingNotificationWork = {
          id: randomUUID(),
          bookingId: booking.id,
          transitionVersion: 1,
          type:
            status === BookingStatus.PENDING
              ? BOOKING_EVENTS.REQUESTED
              : BOOKING_EVENTS.CONFIRMED,
          tripId: trip.id,
          passengerId,
          driverId: trip.driverId,
          actorId: authority.kind==='RECURRING' ? authority.actorId??null : passengerId,
          status,
          bookingCode: booking.bookingCode,
          estimatedTotalAmount: estimate,
        };
        const displaced =
          status === BookingStatus.CONFIRMED
            ? await this.pendingCapacity.rejectUnfillable(
                manager,
                trip,
                new Date(now),
              )
            : [];
        const notices: CreatedNotification[] = [];
        for (const noticeWork of [work,...displaced.map((b) => capacityRejectionWork(b,trip))]) {
          notices.push(...await this.notifications.persistForBoth(manager,noticeWork));
        }
        return {booking,notices};
  }
  async openConfirmedChat(manager: EntityManager, bookingId: string, confirmedAt: Date): Promise<void> {
    const { chatMessageRetentionDays } = await this.settings.getAppSettings(manager);
    await openBookingChat(manager, bookingId, confirmedAt, chatMessageRetentionDays);
  }

  async confirmRecurring(manager:EntityManager,passengerId:string,bookingId:string,rightId:string,actorId:string|null=null):Promise<BookingWriteResult> {
    const hint=await manager.findOneBy(Booking,{id:bookingId});
    if(!hint || hint.passengerId!==passengerId) throw new NotFoundException('Không tìm thấy đặt chỗ.');
    await lockRecurringTripFence(manager,hint.tripId);
    const trip=await manager.findOne(Trip,{where:{id:hint.tripId},lock:{mode:'pessimistic_write'}});
    await lockPassengerSchedule(manager,passengerId);
    const booking=await manager.findOne(Booking,{where:{id:bookingId},lock:{mode:'pessimistic_write'}});
    if(booking.status===BookingStatus.CONFIRMED) return {booking,notices:[]};
    const [{now}]=await manager.query('SELECT clock_timestamp() AS now');
    if(!trip || trip.status!==TripStatus.PUBLISHED || booking.status!==BookingStatus.PENDING || !booking.expiresAt || booking.expiresAt<=new Date(now))
      throw new ConflictException('Yêu cầu không còn đủ điều kiện xác nhận định kỳ.');
    await assertAccountOpen(manager, passengerId);
    await assertTripAcceptsPassengers(manager, trip.driverId);
    const route=await this.routes.resolve({tripId:trip.id,pickup:{longitude:booking.pickupLocation.coordinates[0],latitude:booking.pickupLocation.coordinates[1]},
      dropoff:{longitude:booking.dropoffLocation.coordinates[0],latitude:booking.dropoffLocation.coordinates[1]},pickupTripLegId:booking.pickupTripLegId,
      dropoffTripLegId:booking.dropoffTripLegId,pickupFraction:booking.pickupFraction,dropoffFraction:booking.dropoffFraction},manager,trip.bookingPointPolicy);
    const saved=await manager.find(BookingSegment,{where:{bookingId}});
    if(!sameRecurringSpans(saved,route.spans) || Math.abs(route.pickup.plannedAt.getTime()-booking.plannedPickupTime.getTime())>1)
      throw new ConflictException('Chặng hoặc giờ hẹn đã đổi; cần xem lại đặt chỗ.');
    const confirmed=await confirmedSegments(manager,trip.id),rights=(await readRecurringPriority(manager,[trip.id])).get(trip.id)?.rights??[];
    if(availableWithPriority(trip.totalSeatsOffered,route.spans,confirmed,rights,passengerId)<booking.seatsBooked)
      throw new ConflictException('Không còn đủ ghế trên toàn chặng.');
    const fare=await loadFareSpans(manager,route.spans);
    await assertRecurringBookingAuthority(manager,rightId,passengerId,trip,route.spans,booking.seatsBooked,route.pickup.plannedAt,String(Math.max(...fare.map(span=>Number(span.costPerKm)))));
    const estimate = estimateFareDetails(
      await estimateBookingFare(manager,fare,confirmed,booking.seatsBooked),
      Number(booking.discountPercent ?? 0),
      trip.platformFeePercentSnapshot ?? "10",
    );
    booking.estimatedTotalAmount = estimate.estimatedTotalAmount;
    booking.estimatedFareDetails = estimate.estimatedFareDetails;
    booking.status=BookingStatus.CONFIRMED;booking.transitionVersion+=1;booking.confirmedAt=new Date(now);
    await manager.save(booking);
    await this.openConfirmedChat(manager, booking.id, new Date(now));
    await finalizeRecurringBookingAuthority(manager,rightId,booking.id);
    const displaced=await this.pendingCapacity.rejectUnfillable(manager,trip,new Date(now));
    const work:BookingNotificationWork={id:randomUUID(),bookingId:booking.id,transitionVersion:booking.transitionVersion,type:BOOKING_EVENTS.CONFIRMED,
      tripId:trip.id,passengerId,driverId:trip.driverId,actorId,status:BookingStatus.CONFIRMED,bookingCode:booking.bookingCode,estimatedTotalAmount:booking.estimatedTotalAmount};
    const notices:CreatedNotification[]=[];
    for(const item of [work,...displaced.map(row=>capacityRejectionWork(row,trip))]) notices.push(...await this.notifications.persistForBoth(manager,item));
    return {booking,notices};
  }

}
