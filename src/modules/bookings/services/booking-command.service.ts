import { BoardingCodeService } from "./boarding-code.service";
import { TripPositionService } from "../../trips/services/active/trip-position.service";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "crypto";
import { DataSource, EntityManager } from "typeorm";
import { Trip } from "../../trips/entities/trip.entity";
import { TripStatus } from "../../trips/enums/trip-status.enum";
import { Booking } from "../entities/booking.entity";
import { BookingSegment } from "../entities/booking-segment.entity";
import { BookingStatus } from "../enums/booking-status.enum";
import { BookingRejectionReason } from "../enums/booking-rejection-reason.enum";
import { BOOKING_EVENTS } from "../events/booking-event.constants";
import { CreateBookingInput } from "../dto/create-booking.input";
import { BookingRouteService } from "./booking-route.service";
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

@Injectable()
export class BookingCommandService {
  constructor(
    private readonly db: DataSource,
    private readonly routes: BookingRouteService,
    private readonly notifications: BookingNotificationService,
    private readonly delivery: NotificationDeliveryService,
    private readonly pendingCapacity: PendingCapacityService = new PendingCapacityService(),
    private readonly positions?: TripPositionService,
    private readonly boardingCodes?: BoardingCodeService,
  ) {}

  fingerprint(input: CreateBookingInput): string {
    const canonical = {
      tripId: input.tripId,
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
    };
    return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
  }

  async create(
    passengerId: string,
    input: CreateBookingInput,
  ): Promise<Booking> {
    if (
      !(input.acceptedPickupTime instanceof Date) ||
      !Number.isFinite(input.acceptedPickupTime.getTime()) ||
      !Number.isInteger(input.seatsBooked) ||
      input.seatsBooked < 1 ||
      input.seatsBooked > 4 ||
      !input.pickupLabel?.trim() ||
      !input.dropoffLabel?.trim()
    )
      throw new BadRequestException("Thông tin đặt chỗ không hợp lệ.");
    const fingerprint = this.fingerprint(input);
    const existing = await this.db.getRepository(Booking).findOne({
      where: { passengerId, clientRequestId: input.clientRequestId },
    });
    if (existing) return this.matchRequest(existing, fingerprint);
    try {
      const result = await this.notificationTransaction(async (manager) => {
        const trip = await manager.getRepository(Trip).findOne({
          where: { id: input.tripId },
          lock: { mode: "pessimistic_write" },
        });
        if (!trip || trip.status !== TripStatus.PUBLISHED)
          throw new NotFoundException(
            "Không tìm thấy chuyến đi đang mở đặt chỗ.",
          );
        // Another request may have committed the same key while this one waited for the trip lock.
        const committed = await manager.getRepository(Booking).findOne({
          where: { passengerId, clientRequestId: input.clientRequestId },
        });
        if (committed)
          return {
            booking: this.matchRequest(committed, fingerprint),
            work: null,
          };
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
        );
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
        if (route.pickup.plannedAt <= new Date(now))
          throw new ConflictException("Đã qua thời gian đón dự kiến.");
        const confirmed = await this.confirmedSegments(manager, trip.id);
        if (
          minimumAvailableSeats(
            trip.totalSeatsOffered,
            route.spans,
            confirmed,
          ) < input.seatsBooked
        )
          throw new ConflictException(
            "Không còn đủ ghế trên toàn bộ chặng đã chọn.",
          );
        const fareSpans = await this.fareSpans(manager, route.spans);
        const estimate = await estimateBookingFare(
          manager,
          fareSpans,
          confirmed,
          input.seatsBooked,
        );
        const status = trip.isInstantBooking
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
          pickupFraction: route.pickup.fraction,
          pickupLocation: {
            type: "Point",
            coordinates: [route.pickup.longitude, route.pickup.latitude],
          },
          pickupLabel: input.pickupLabel.trim(),
          plannedPickupTime: input.acceptedPickupTime,
          originalAcceptedPickupTime: input.acceptedPickupTime,
          dropoffTripLegId: route.dropoff.tripLegId,
          dropoffFraction: route.dropoff.fraction,
          dropoffLocation: {
            type: "Point",
            coordinates: [route.dropoff.longitude, route.dropoff.latitude],
          },
          dropoffLabel: input.dropoffLabel.trim(),
          plannedDropoffTime: route.dropoff.plannedAt,
          seatsBooked: input.seatsBooked,
          status,
          estimatedTotalAmount: estimate,
          expiresAt:
            status === BookingStatus.PENDING ? input.acceptedPickupTime : null,
          confirmedAt:
            status === BookingStatus.CONFIRMED ? new Date(now) : null,
        });
        await manager.getRepository(Booking).save(booking);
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
          actorId: passengerId,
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
        return {
          booking,
          work,
          extraWork: displaced.map((b) => this.capacityRejectionWork(b, trip)),
        };
      });
      await this.delivery.enqueueCreated(result.created);
      return result.booking;
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        const raced = await this.db.getRepository(Booking).findOne({
          where: { passengerId, clientRequestId: input.clientRequestId },
        });
        if (raced) return this.matchRequest(raced, fingerprint);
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
      const trip = await manager.getRepository(Trip).findOne({
        where: { id: reference.tripId },
        lock: { mode: "pessimistic_write" },
      });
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
        const confirmed = await this.confirmedSegments(manager, trip.id);
        if (
          minimumAvailableSeats(trip.totalSeatsOffered, spans, confirmed) <
          booking.seatsBooked
        )
          throw new ConflictException(
            "Không còn đủ ghế trên toàn bộ chặng đã chọn.",
          );
        booking.estimatedTotalAmount = await estimateBookingFare(
          manager,
          await this.fareSpans(manager, spans),
          confirmed,
          booking.seatsBooked,
        );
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
          extraWork: displaced.map((b) => this.capacityRejectionWork(b, trip)),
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
        booking.cancellationExplanation = explanation || undefined;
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
        booking.cancellationReason = explanation || null;
        const work = await this.applyTransition(
          manager,
          booking,
          trip,
          BookingStatus.CANCELLED,
          actorId,
          clock,
        );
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

  private capacityRejectionWork(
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
      estimatedTotalAmount: booking.estimatedTotalAmount,
      rejectionReasonCode: booking.rejectionReasonCode,
      driverRejectionExplanation: booking.driverRejectionExplanation,
    };
  }

  private matchRequest(existing: Booking, fingerprint: string): Booking {
    if (existing.requestFingerprint !== fingerprint)
      throw new ConflictException("Mã yêu cầu đã được dùng cho đặt chỗ khác.");
    return existing;
  }

  private async confirmedSegments(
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

  private async fareSpans(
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
}
