import { assertAccountOpen } from '../../account-locks/account-lock-gate';
import { BookingMeetingLabelsService } from './booking-meeting-labels.service';
import { closeBookingChat } from '../../chat/services/booking-chat-lifecycle';
import { assertPassengerScheduleAvailable } from "./passenger-schedule";
import { availableWithPriority } from '../../trips/engines/recurring-priority.engine';
import { readRecurringPriority, lockRecurringTripFence, lockPassengerSchedule, consumeConfirmedRecurringRights } from '../../trips/services/recurring/recurring-priority-data';
import { BookingWriterService } from './booking-writer.service';
import { estimateFareDetails } from '../engines/repeat-passenger-discount.engine';
import { bookingFingerprint, matchBookingRequest, confirmedSegments, fareSpans, capacityRejectionWork } from './booking-write-data';
import { BoardingCodeService } from "./boarding-code.service";
import { TripPositionService } from "../../trips/services/active/trip-position.service";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "crypto";
import { DataSource, EntityManager } from "typeorm";
import { Trip } from "../../trips/entities/trip.entity";
import { TripStatus } from "../../trips/enums/trip-status.enum";
import { Booking } from "../entities/booking.entity";
import { BookingSegment } from "../entities/booking-segment.entity";
import { BookingStatus } from "../enums/booking-status.enum";
import { BookingRejectionReason } from "../enums/booking-rejection-reason.enum";
import { BOOKING_EVENTS } from "../events/booking-event.constants";
import { CreateBookingInput } from "../dto/create-booking.input";
import { BookingNotificationService } from "../../notifications/services/booking-notification.service";
import {
  NotificationDeliveryService,
  CreatedNotification,
} from "../../notifications/services/notification-delivery.service";
import { BookingNotificationWork } from "../events/booking-notification-work";
import {
  FareSpan,
  estimateBookingFare,
} from "../engines/estimated-fare.engine";
import {
  LegSpan,
  minimumAvailableSeats,
} from "../engines/seat-capacity.engine";
import { PendingCapacityService } from "./pending-capacity.service";
import { BookingWalletHoldService } from "../../wallets/services/accounts/booking-wallet-hold.service";
import { lifecycleNotificationId } from "../../notifications/utils/lifecycle-notification-id";
import { formatRecordedVnd } from "../engines/finalized-fare.engine";

@Injectable()
export class BookingCommandService {
  constructor(
    private readonly db: DataSource,
    private readonly writer: BookingWriterService,
    private readonly notifications: BookingNotificationService,
    private readonly delivery: NotificationDeliveryService,
    private readonly pendingCapacity: PendingCapacityService = new PendingCapacityService(),
    private readonly positions?: TripPositionService,
    private readonly boardingCodes?: BoardingCodeService,
    private readonly walletHolds?: BookingWalletHoldService,
    private readonly meetingLabels?: BookingMeetingLabelsService,
  ) {}

  fingerprint(input: CreateBookingInput): string { return bookingFingerprint(input); }

  async create(passengerId: string, input: CreateBookingInput): Promise<Booking> {
    if (!(input.acceptedPickupTime instanceof Date) || !Number.isFinite(input.acceptedPickupTime.getTime()) ||
      !Number.isInteger(input.seatsBooked) || input.seatsBooked<1 || input.seatsBooked>4 || !input.pickupLabel?.trim() || !input.dropoffLabel?.trim())
      throw new BadRequestException('Thông tin đặt chỗ không hợp lệ.');
    const fingerprint = bookingFingerprint(input);
    const existing = await this.db.getRepository(Booking).findOne({where:{passengerId,clientRequestId:input.clientRequestId}});
    if (existing) return matchBookingRequest(existing,fingerprint);
    try {
      const labels = await this.meetingLabels?.resolve(input.pickup, input.dropoff);
      const result = await this.db.transaction(manager =>
        this.writer.create(manager, passengerId, input, { kind: 'ORDINARY' }, labels));

      await this.delivery.enqueueCreated(result.notices);
      return result.booking;
    } catch(error) {
      if ((error as {code?:string}).code==='23505') {
        const existing = await this.db.getRepository(Booking).findOne({where:{passengerId,clientRequestId:input.clientRequestId}});
        if(existing) return matchBookingRequest(existing,fingerprint);
      }
      throw error;
    }
  }

  async confirm(driverId: string, bookingId: string): Promise<Booking> {
    const result = await this.transition("confirm", driverId, bookingId);
    if (result.expired)
      throw new ConflictException("Yêu cầu đặt chỗ đã hết hạn.");
    return result.booking;
  }

  async reject(
    driverId: string,
    bookingId: string,
    explanation?: string,
  ): Promise<Booking> {
    if (
      explanation !== undefined &&
      (!explanation.trim() || explanation.trim().length > 200)
    )
      throw new BadRequestException(
        "Lý do từ chối phải có từ 1 đến 200 ký tự.",
      );
    return (
      await this.transition(
        "reject",
        driverId,
        bookingId,
        explanation?.trim() ?? "Không thể nhận yêu cầu này",
      )
    ).booking;
  }

  async cancel(
    actorId: string,
    bookingId: string,
    explanation?: string,
  ): Promise<Booking> {
    if (explanation !== undefined && explanation.trim().length > 200)
      throw new BadRequestException("Lý do tối đa 200 ký tự.");
    return (
      await this.transition("cancel", actorId, bookingId, explanation?.trim())
    ).booking;
  }

  async expireDue(bookingId: string): Promise<boolean> {
    return (await this.transition("expire", null, bookingId)).expired;
  }

  async switchWalletToCash(passengerId: string, bookingId: string): Promise<boolean> {
    const notices = await this.db.transaction(async (manager) => {
      await manager.query(
        'SELECT id FROM trips WHERE id = (SELECT trip_id FROM bookings WHERE id = $1 AND passenger_id = $2) FOR UPDATE',
        [bookingId, passengerId],
      );
      const [booking] = await manager.query(
        `SELECT b.status, t.driver_id,
          EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id = b.id AND e.event_type = 'BOARD') AS boarded
         FROM bookings b JOIN trips t ON t.id = b.trip_id
         WHERE b.id = $1 AND b.passenger_id = $2 FOR UPDATE OF b`,
        [bookingId, passengerId],
      );
      if (!booking) throw new NotFoundException('Không tìm thấy đặt chỗ.');
      if (booking.boarded || ![BookingStatus.PENDING, BookingStatus.CONFIRMED].includes(booking.status)) {
        throw new ConflictException('Không thể đổi phương thức thanh toán của đặt chỗ này.');
      }
      const [hold] = await manager.query(
        'SELECT amount_vnd, released_at FROM booking_wallet_holds WHERE booking_id = $1',
        [bookingId],
      );
      if (!hold || !this.walletHolds) throw new ConflictException('Đặt chỗ chưa dùng Ví RouteShare.');
      if (hold.released_at) return [];
      const released = await this.walletHolds.release(manager, bookingId);
      return this.delivery.persist(manager, {
        eventId: lifecycleNotificationId('wallet.booking_switched_to_cash', bookingId),
        type: 'wallet.booking_switched_to_cash',
        bookingId,
        aggregateVersion: 1,
        messages: [
          {
            recipientId: passengerId,
            title: 'Đã đổi sang thanh toán tiền mặt',
            body: `Đã trả ${formatRecordedVnd(released.toString())} về số dư khả dụng.`,
          },
          {
            recipientId: booking.driver_id,
            title: 'Khách đã đổi phương thức thanh toán',
            body: 'Đặt chỗ này sẽ thanh toán bằng tiền mặt.',
          },
        ],
      });
    });
    await this.delivery.enqueueCreated(notices);
    return true;
  }

  private async transition(
    action: "confirm" | "reject" | "cancel" | "expire",
    actorId: string | null,
    bookingId: string,
    explanation?: string,
  ): Promise<{ booking: Booking; expired: boolean }> {
    const reference = await this.db
      .getRepository(Booking)
      .findOne({ where: { id: bookingId } });
    if (!reference) throw new NotFoundException("Không tìm thấy đặt chỗ.");
    const result = await this.notificationTransaction(async (manager) => {
      await lockRecurringTripFence(manager,reference.tripId);
      const trip = await manager.getRepository(Trip).findOne({
        where: { id: reference.tripId },
        lock: { mode: "pessimistic_write" },
      });
      await lockPassengerSchedule(manager,reference.passengerId);
      const booking = await manager.getRepository(Booking).findOne({
        where: { id: bookingId },
        lock: { mode: "pessimistic_write" },
      });
      if (!trip || !booking)
        throw new NotFoundException("Không tìm thấy đặt chỗ.");
      if (
        actorId &&
        actorId !== booking.passengerId &&
        actorId !== trip.driverId
      )
        throw new NotFoundException("Không tìm thấy đặt chỗ.");
      if (
        (action === "confirm" || action === "reject") &&
        actorId !== trip.driverId
      )
        throw new ConflictException(
          "Chỉ tài xế của chuyến mới có thể duyệt yêu cầu.",
        );
      const [{ now }] = await manager.query("SELECT clock_timestamp() AS now");
      const clock = new Date(now);
      if (
        action === "expire" &&
        (booking.status !== BookingStatus.PENDING ||
          !booking.expiresAt ||
          clock < booking.expiresAt)
      )
        return { booking, expired: false, work: null };
      if (action === "confirm" && booking.status === BookingStatus.CONFIRMED)
        return { booking, expired: false, work: null };
      if (action === "reject" && booking.status === BookingStatus.REJECTED)
        return { booking, expired: false, work: null };
      if (
        action === "cancel" &&
        booking.status === BookingStatus.CANCELLED &&
        booking.cancelledBy === actorId
      )
        return { booking, expired: false, work: null };
      if (
        action === "confirm" &&
        booking.status === BookingStatus.PENDING &&
        booking.expiresAt &&
        clock >= booking.expiresAt
      ) {
        const work = await this.applyTransition(
          manager,
          booking,
          trip,
          BookingStatus.EXPIRED,
          null,
          clock,
        );
        return { booking, expired: true, work };
      }
      if (action === "expire") {
        const work = await this.applyTransition(
          manager,
          booking,
          trip,
          BookingStatus.EXPIRED,
          null,
          clock,
        );
        return { booking, expired: true, work };
      }
      if (action !== "cancel" && clock >= booking.plannedPickupTime)
        throw new ConflictException("Đã qua thời gian đón dự kiến.");
      if (action === "confirm" && booking.status === BookingStatus.PENDING) {
        await assertAccountOpen(manager, trip.driverId);
        await assertPassengerScheduleAvailable(manager, booking.passengerId, trip.id, booking.plannedPickupTime, booking.plannedDropoffTime);
        if (
          trip.status !== TripStatus.PUBLISHED &&
          trip.status !== TripStatus.IN_PROGRESS
        )
          throw new ConflictException(
            "Chuyến đi không còn mở để xác nhận đặt chỗ.",
          );
        if (trip.status === TripStatus.IN_PROGRESS) {
          if (!this.positions)
            throw new ConflictException("Chưa có dữ liệu tiến độ xe.");
          await this.positions.assertCanApprove(
            manager,
            trip.id,
            booking.pickupTripLegId,
            Number(booking.pickupFraction),
          );
        }
        const segments = await manager
          .getRepository(BookingSegment)
          .find({ where: { bookingId } });
        const spans = segments.map((s) => ({
          tripLegId: s.tripLegId,
          startFraction: s.startFraction,
          endFraction: s.endFraction,
        }));
        const confirmed = await confirmedSegments(manager, trip.id);
        const rights=(await readRecurringPriority(manager,[trip.id])).get(trip.id)?.rights??[];
        if (
          availableWithPriority(trip.totalSeatsOffered,spans,confirmed,rights,booking.passengerId) <
          booking.seatsBooked
        )
          throw new ConflictException(
            "Không còn đủ ghế trên toàn bộ chặng đã chọn.",
          );
        const estimate = estimateFareDetails(await estimateBookingFare(
          manager,
          await fareSpans(manager, spans),
          confirmed,
          booking.seatsBooked,
        ), Number(booking.discountPercent ?? 0),
          trip.status === TripStatus.IN_PROGRESS && trip.journeyFarePolicyVersion !== 2
            ? "0"
            : trip.platformFeePercentSnapshot ?? "10",
          booking.pickupSurchargeVnd ?? 0,
        );
        booking.estimatedTotalAmount = estimate.estimatedTotalAmount;
        booking.estimatedFareDetails = estimate.estimatedFareDetails;
        const work = await this.applyTransition(
          manager,
          booking,
          trip,
          BookingStatus.CONFIRMED,
          actorId,
          clock,
        );
        const displaced = await this.pendingCapacity.rejectUnfillable(
          manager,
          trip,
          clock,
        );
        return {
          booking,
          expired: false,
          work,
          extraWork: displaced.map((b) => capacityRejectionWork(b, trip)),
        };
      }
      if (action === "reject" && booking.status === BookingStatus.PENDING) {
        booking.rejectionReasonCode = BookingRejectionReason.DRIVER_DECLINED;
        booking.driverRejectionExplanation =
          explanation ?? "Không thể nhận yêu cầu này";
        const work = await this.applyTransition(
          manager,
          booking,
          trip,
          BookingStatus.REJECTED,
          actorId,
          clock,
        );
        return { booking, expired: false, work };
      }
      if (
        action === "cancel" &&
        (booking.status === BookingStatus.PENDING ||
          booking.status === BookingStatus.CONFIRMED) &&
        (actorId === booking.passengerId ||
          (actorId === trip.driverId &&
            booking.status === BookingStatus.CONFIRMED))
      ) {
        const boarded = await manager.query(
          "SELECT 1 FROM booking_stop_events WHERE booking_id=$1 AND event_type='BOARD'",
          [bookingId],
        );
        if (boarded.length)
          throw new ConflictException(
            "Khách đã lên xe, không thể hủy đặt chỗ.",
          );
        if (
          ![TripStatus.PUBLISHED, TripStatus.IN_PROGRESS].includes(trip.status)
        )
          throw new ConflictException("Chuyến đã kết thúc, không thể hủy.");
        if (
          actorId === booking.passengerId &&
          clock.getTime() >=
            new Date(booking.plannedPickupTime).getTime() + 15 * 60000
        )
          booking.lateCancellationEligibleAt ??= clock;
        const trimmedExplanation = explanation?.trim() || undefined;
        booking.cancellationExplanation = trimmedExplanation;
        booking.cancellationReasonCode =
          actorId === booking.passengerId
            ? booking.originalAcceptedPickupTime &&
              booking.originalAcceptedPickupTime.getTime() !==
                booking.plannedPickupTime.getTime()
              ? "DRIVER_SCHEDULE_CHANGED"
              : booking.lateCancellationEligibleAt
                ? "PICKUP_DELAYED"
                : "PASSENGER_CANCELLED"
            : "DRIVER_CANCELLED";
        booking.cancellationReason = trimmedExplanation ?? null;
        const work = await this.applyTransition(
          manager,
          booking,
          trip,
          BookingStatus.CANCELLED,
          actorId,
          clock,
        );
        if(actorId===booking.passengerId) await manager.query(`INSERT INTO recurring_trip_enrollment_exceptions
          (enrollment_id,from_local_date,through_local_date,reason,actor_id)
          SELECT DISTINCT e.id,o.local_date,o.local_date,'CANCELLED',$2::uuid
          FROM recurring_trip_enrollments e JOIN recurring_trip_occurrences o ON o.template_id=e.template_id
          WHERE e.passenger_id=$2 AND (o.current_trip_id=$1 OR EXISTS(SELECT 1 FROM recurring_trip_enrollment_occurrences r
            WHERE r.enrollment_id=e.id AND r.occurrence_id=o.id AND r.trip_id=$1)) ON CONFLICT DO NOTHING`,[trip.id,actorId]);
        return { booking, expired: false, work };
      }
      throw new ConflictException(
        "Không thể thay đổi trạng thái đặt chỗ hiện tại.",
      );
    });
    if (
      action === "cancel" &&
      result.booking.status === BookingStatus.CANCELLED
    )
      await this.boardingCodes?.invalidate(bookingId);
    await this.delivery.enqueueCreated(result.created);
    return result;
  }

  private notificationTransaction<
    T extends {
      work?: BookingNotificationWork | null;
      extraWork?: BookingNotificationWork[];
    },
  >(
    callback: (manager: EntityManager) => Promise<T>,
  ): Promise<T & { created: CreatedNotification[] }> {
    return this.db.transaction(async (manager) => {
      const result = await callback(manager);
      const created: CreatedNotification[] = [];
      for (const work of [result.work, ...(result.extraWork ?? [])]) {
        if (work)
          created.push(
            ...(await this.notifications.persistForBoth(manager, work)),
          );
      }
      return { ...result, created };
    });
  }


  private async applyTransition(
    manager: EntityManager,
    booking: Booking,
    trip: Trip,
    status: BookingStatus,
    actorId: string | null,
    now: Date,
  ): Promise<BookingNotificationWork> {
    booking.status = status;
    booking.transitionVersion += 1;
    if (status === BookingStatus.CONFIRMED) booking.confirmedAt = now;
    if (status === BookingStatus.CANCELLED) {
      booking.cancelledAt = now;
      booking.cancelledBy = actorId;
    }
    await manager.getRepository(Booking).save(booking);
    let walletReleasedVnd: string | undefined;
    if (
      status === BookingStatus.REJECTED ||
      status === BookingStatus.CANCELLED ||
      status === BookingStatus.EXPIRED
    ) {
      const released = await this.walletHolds?.release(manager, booking.id);
      if (released && released > 0n) walletReleasedVnd = released.toString();
    }
    if (status === BookingStatus.CANCELLED) await closeBookingChat(manager, booking.id, now, 'IMMEDIATE');
    if (status === BookingStatus.CONFIRMED) {
      await this.writer.openConfirmedChat(manager, booking.id, now);
      await consumeConfirmedRecurringRights(manager, booking.id);
    }
    const type = {
      [BookingStatus.CONFIRMED]: BOOKING_EVENTS.CONFIRMED,
      [BookingStatus.REJECTED]: BOOKING_EVENTS.REJECTED,
      [BookingStatus.CANCELLED]: BOOKING_EVENTS.CANCELLED,
      [BookingStatus.EXPIRED]: BOOKING_EVENTS.EXPIRED,
    }[status];
    if (!type)
      throw new BadRequestException("Trạng thái đặt chỗ không hợp lệ.");
    return {
      id: randomUUID(),
      bookingId: booking.id,
      transitionVersion: booking.transitionVersion,
      type,
      tripId: trip.id,
      passengerId: booking.passengerId,
      driverId: trip.driverId,
      actorId,
      status,
      bookingCode: booking.bookingCode,
      walletReleasedVnd,
      estimatedTotalAmount: booking.estimatedTotalAmount,
      rejectionReasonCode: booking.rejectionReasonCode,
      driverRejectionExplanation: booking.driverRejectionExplanation,
    };
  }




}
