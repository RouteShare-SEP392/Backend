import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "crypto";
import { DataSource, EntityManager, In } from "typeorm";
import { RedisService } from "../../../core/redis/redis.service";
import { Trip } from "../entities/trip.entity";
import { TripChange } from "../entities/trip-change.entity";
import { TripStop } from "../entities/trip-stop.entity";
import { RecurringTripOccurrence } from "../entities/recurring-trip-occurrence.entity";
import { TripStatus } from "../enums/trip-status.enum";
import { Booking } from "../../bookings/entities/booking.entity";
import { BookingStatus } from "../../bookings/enums/booking-status.enum";
import { BOOKING_EVENTS } from "../../bookings/events/booking-event.constants";
import { SettingsService } from "../../settings/services/settings.service";
import {
  CreatedNotification,
  NotificationDeliveryService,
} from "../../notifications/services/notification-delivery.service";
import {
  segmentSummary,
  vietnamNotificationTime,
} from "../../notifications/services/notification-content";
import { TripScheduleService } from "./trip-schedule.service";
import {
  TripPublicationService,
} from "./trip-publication.service";
import { TripsService } from "./trips.service";
import { lifecycleNotificationId } from "./trip-no-show.service";
import {
  CancelDriverTripInput,
} from "../dto/trip-change.input";
import { TripChangeResult } from "../dto/trip-change.dto";

@Injectable()
export class TripChangeService {
  constructor(
    private readonly db: DataSource,
    private readonly schedule: TripScheduleService,
    private readonly publication: TripPublicationService,
    private readonly settings: SettingsService,
    private readonly trips: TripsService,
    private readonly delivery: NotificationDeliveryService,
    private readonly redis: RedisService,
  ) {}
  private digest(value: unknown): string {
    return createHash("sha256").update(JSON.stringify(value)).digest("hex");
  }
  private result(change: TripChange): TripChangeResult {
    return {
      operationId: change.id,
      tripId: change.tripId,
      revision: change.revision,
      replacementTripId: change.replacementTripId,
    };
  }
  private async locked(
    m: EntityManager,
    ownerId: string,
    tripId: string,
  ): Promise<Trip> {
    const ref = await m.findOne(Trip, { where: { id: tripId } });
    if (!ref || ref.driverId !== ownerId)
      throw new NotFoundException("Không tìm thấy chuyến đi.");
    await this.schedule.lockResources(m, ownerId, [ref.vehicleId]);
    const trip = await m.findOne(Trip, {
      where: { id: tripId },
      lock: { mode: "pessimistic_write" },
    });
    if (!trip || trip.driverId !== ownerId)
      throw new NotFoundException("Không tìm thấy chuyến đi.");
    return trip;
  }
  private async activeBookings(
    m: EntityManager,
    tripId: string,
  ): Promise<Booking[]> {
    return m.find(Booking, {
      where: {
        tripId,
        status: In([BookingStatus.PENDING, BookingStatus.CONFIRMED]),
      },
      order: { id: "ASC" },
      lock: { mode: "pessimistic_write" },
    });
  }
  private async clock(m: EntityManager): Promise<Date> {
    const [{ now }] = await m.query("SELECT clock_timestamp() AS now");
    return new Date(now);
  }
  private async prior(
    m: EntityManager,
    actorId: string,
    key: string,
    fingerprint: string,
  ): Promise<TripChange | undefined> {
    await m.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `trip-change:${actorId}:${key}`,
    ]);
    const prior = await m.findOne(TripChange, {
      where: { actorId, clientRequestId: key },
    });
    if (prior && prior.fingerprint !== fingerprint)
      throw new ConflictException("Mã yêu cầu đã được dùng cho thay đổi khác.");
    return prior ?? undefined;
  }
  private checkRevision(trip: Trip, expected: number): void {
    if ((trip.revision ?? 1) !== expected)
      throw new ConflictException(
        "Chuyến đi đã thay đổi. Vui lòng tải lại trước khi xác nhận.",
      );
  }
  private snapshot(trip: Trip): Record<string, unknown> {
    return {
      status: trip.status,
      departureTime: trip.departureTime,
      estimatedArrivalTime: trip.estimatedArrivalTime,
      originalDepartureTime: trip.originalDepartureTime ?? trip.departureTime,
    };
  }
  private async bookingNotice(
    m: EntityManager,
    trip: Trip,
    b: Booking,
    type: string,
    title: string,
    detail: string,
  ): Promise<CreatedNotification[]> {
    return this.delivery.persist(m, {
      eventId: lifecycleNotificationId(type, `${b.id}:${b.transitionVersion}`),
      type,
      bookingId: b.id,
      aggregateVersion: b.transitionVersion,
      messages: [...new Set([b.passengerId, trip.driverId])].map(
        (recipientId) => ({
          recipientId,
          title,
          body: `${segmentSummary(b.pickupLabel, b.dropoffLabel, b.plannedPickupTime, b.seatsBooked)} ${detail}`,
        }),
      ),
    });
  }
  private async auditBefore(
    m: EntityManager,
    trip: Trip,
    bookings: Booking[],
  ): Promise<Record<string, unknown>> {
    const occurrence = await m.findOne(RecurringTripOccurrence, {
      where: { currentTripId: trip.id },
    });
    return {
      ...this.snapshot(trip),
      bookings: bookings.map((b) => ({
        id: b.id,
        status: b.status,
        transitionVersion: b.transitionVersion,
        plannedPickupTime: b.plannedPickupTime,
        originalAcceptedPickupTime:
          b.originalAcceptedPickupTime ?? b.plannedPickupTime,
        seatsBooked: b.seatsBooked,
      })),
      recurring: occurrence
        ? {
            templateId: occurrence.templateId,
            localDate: occurrence.localDate,
            batchId: occurrence.batchId,
          }
        : null,
    };
  }
  private async cancelState(
    m: EntityManager,
    trip: Trip,
    bookings: Booking[],
    reason: string,
    explanation: string | undefined,
    clock: Date,
    replacementId?: string,
  ): Promise<CreatedNotification[]> {
    const created: CreatedNotification[] = [];
    trip.status = TripStatus.CANCELLED;
    trip.cancelledBy = trip.driverId;
    trip.cancellationReason = reason;
    trip.replacementTripId = replacementId;
    trip.revision = (trip.revision ?? 1) + 1;
    await m.save(Trip, trip);
    const cause =
      reason === "DRIVER_ROUTE_CHANGED"
        ? "Tài xế đã cập nhật tuyến đường."
        : reason === "DRIVER_SCHEDULE_CHANGED"
          ? "Tài xế đã đổi giờ vượt giới hạn cho phép."
          : "Tài xế đã hủy chuyến.";
    for (const b of bookings) {
      b.status = BookingStatus.CANCELLED;
      b.cancelledBy = trip.driverId;
      b.cancelledAt = clock;
      b.transitionVersion += 1;
      b.cancellationReasonCode = reason;
      b.cancellationReason = cause;
      b.cancellationExplanation = explanation;
      await m.save(Booking, b);
      created.push(
        ...(await this.bookingNotice(
          m,
          trip,
          b,
          BOOKING_EVENTS.CANCELLED,
          "Đặt chỗ đã bị hủy",
          `${cause}${explanation ? " " + explanation : ""}${replacementId ? " Mở đặt chỗ để xem chuyến thay thế và đặt lại." : ""}`,
        )),
      );
    }
    created.push(
      ...(await this.delivery.persist(m, {
        eventId: lifecycleNotificationId(
          "trip.cancelled",
          `${trip.id}:${trip.revision}`,
        ),
        type: "trip.cancelled",
        tripId: trip.id,
        aggregateVersion: trip.revision,
        messages: [
          {
            recipientId: trip.driverId,
            title: "Đã hủy chuyến đi",
            body: `Khởi hành ${vietnamNotificationTime(trip.departureTime)} · ${bookings.length} đặt chỗ bị hủy. ${cause}${explanation ? " " + explanation : ""}`,
          },
        ],
      })),
    );
    return created;
  }
  private async cleanup(bookings: Booking[]): Promise<void> {
    for (const b of bookings)
      try {
        await this.redis.evalStrict(
          'return redis.call("DEL",KEYS[1],KEYS[2])',
          [`boarding:code:${b.id}`, `boarding:attempts:${b.id}`],
          [],
        );
      } catch {
        /* Authoritative state already revokes access. */
      }
  }
  async cancelTrip(
    ownerId: string,
    input: CancelDriverTripInput,
  ): Promise<TripChangeResult> {
    const explanation = input.explanation.trim();
    if (!explanation || explanation.length > 200)
      throw new BadRequestException(
        "Vui lòng nhập lý do hủy chuyến, tối đa 200 ký tự.",
      );
    const fingerprint = this.digest([
      "CANCEL",
      input.tripId,
      input.expectedRevision,
      explanation,
    ]);
    const outcome = await this.db.transaction(async (m) => {
      const previous = await this.prior(
        m,
        ownerId,
        input.clientRequestId,
        fingerprint,
      );
      if (previous)
        return { result: this.result(previous), created: [], bookings: [] };
      const trip = await this.locked(m, ownerId, input.tripId);
      this.checkRevision(trip, input.expectedRevision);
      if (![TripStatus.PUBLISHED, TripStatus.IN_PROGRESS].includes(trip.status))
        throw new ConflictException(
          "Chuyến đi không thể hủy ở trạng thái hiện tại.",
        );
      const board = await m.query(
        "SELECT e.id FROM booking_stop_events e JOIN bookings b ON b.id=e.booking_id WHERE b.trip_id=$1 AND e.event_type='BOARD' LIMIT 1",
        [trip.id],
      );
      if (board.length)
        throw new ConflictException(
          "Chuyến đã đón khách; không thể hủy bằng thao tác này.",
        );
      const bookings = await this.activeBookings(m, trip.id);
      const before = await this.auditBefore(m, trip, bookings);
      const clock = await this.clock(m);
      const created = await this.cancelState(
        m,
        trip,
        bookings,
        "DRIVER_CANCELLED",
        explanation,
        clock,
      );
      const change = await m.save(
        TripChange,
        m.create(TripChange, {
          tripId: trip.id,
          actorId: ownerId,
          clientRequestId: input.clientRequestId,
          fingerprint,
          revision: trip.revision,
          reasonCode: "DRIVER_CANCELLED",
          explanation,
          beforeValues: before,
          afterValues: {
            ...this.snapshot(trip),
            notificationIds: created.map((n) => n.id),
          },
          affectedBookingIds: bookings.map((b) => b.id),
        }),
      );
      return { result: this.result(change), created, bookings };
    });
    if (outcome.created.length)
      await this.delivery.enqueueCreated(outcome.created);
    void this.cleanup(outcome.bookings);
    return outcome.result;
  }
}
