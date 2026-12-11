import { TripLifecycleSchedulerService } from "../lifecycle/trip-lifecycle-scheduler.service";
import { TripChangeItineraryService } from "./trip-change-itinerary.service";
import { TripChangeEffectsService } from "./trip-change-effects.service";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "crypto";
import { DataSource, EntityManager, In } from "typeorm";
import { Trip } from "../../entities/trip.entity";
import { TripChange } from "../../entities/trip-change.entity";
import { RecurringTripOccurrence } from "../../entities/recurring-trip-occurrence.entity";
import { TripStatus } from "../../enums/trip-status.enum";
import { Booking } from "../../../bookings/entities/booking.entity";
import { BookingStatus } from "../../../bookings/enums/booking-status.enum";
import {
  CreatedNotification,
  NotificationDeliveryService,
} from "../../../notifications/services/notification-delivery.service";
import { TripScheduleService } from "../publication/trip-schedule.service";
import {
  PreparedTrip,
  TripPublicationService,
} from "../publication/trip-publication.service";
import { TripsService } from "../trips.service";
import {
  CancelDriverTripInput,
  ChangeTripInput,
  PreviewTripChangeInput,
} from "../../dto/trip-change.input";
import { TripChangePreview, TripChangeResult } from "../../dto/trip-change.dto";
import { classifyTripChange } from "../../engines/trip-change.engine";
import { rebasePreparedTrip } from "../../engines/recurring-trip.engine";

@Injectable()
export class TripChangeService {
  constructor(
    private readonly db: DataSource,
    private readonly schedule: TripScheduleService,
    private readonly publication: TripPublicationService,
    private readonly itinerary: TripChangeItineraryService,
    private readonly trips: TripsService,
    private readonly delivery: NotificationDeliveryService,
    private readonly effects: TripChangeEffectsService,
    private readonly lifecycle: TripLifecycleSchedulerService,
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
  private async assertEditWindow(
    manager: EntityManager,
    trip: Trip,
    proposedDeparture: Date,
    cutoffMinutes: number,
  ): Promise<void> {
    const now = await this.clock(manager);
    const deadline =
      Math.min(trip.departureTime.getTime(), proposedDeparture.getTime()) -
      cutoffMinutes * 60000;
    if (now.getTime() >= deadline)
      throw new ConflictException(
        `Chuyến đã đến hạn chỉnh sửa (${cutoffMinutes} phút trước giờ khởi hành hiện tại hoặc giờ mới). Nếu không thể thực hiện chuyến, bạn có thể hủy chuyến và thông báo cho khách.`,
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
      const created = await this.effects.cancelState(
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
    void this.effects.cleanup(outcome.bookings);
    return outcome.result;
  }
  private previewValue(
    trip: Trip,
    input: PreviewTripChangeInput,
    bookings: Booking[],
    tolerance: number,
    routeDigest: string,
    routeChanged: boolean,
  ): TripChangePreview {
    const reasonCode = classifyTripChange(
      trip.originalDepartureTime ?? trip.departureTime,
      input.departureTime,
      tolerance,
      routeChanged,
    );
    const previewFingerprint = this.digest([
      trip.id,
      trip.revision ?? 1,
      trip.departureTime.toISOString(),
      input.departureTime.toISOString(),
      tolerance,
      routeDigest,
      bookings.map((b) => [b.id, b.status, b.transitionVersion]),
    ]);
    return {
      tripId: trip.id,
      revision: trip.revision ?? 1,
      originalDepartureTime: trip.originalDepartureTime ?? trip.departureTime,
      previousDepartureTime: trip.departureTime,
      proposedDepartureTime: input.departureTime,
      toleranceMinutes: tolerance,
      pendingCount: bookings.filter((b) => b.status === BookingStatus.PENDING)
        .length,
      confirmedCount: bookings.filter(
        (b) => b.status === BookingStatus.CONFIRMED,
      ).length,
      requiresReplacement: reasonCode !== "RETIME",
      reasonCode,
      previewFingerprint,
    };
  }
  async previewTripChange(
    ownerId: string,
    input: PreviewTripChangeInput,
  ): Promise<TripChangePreview> {
    const reference = await this.trips.findTripById(input.tripId);
    if (reference.driverId !== ownerId)
      throw new NotFoundException("Không tìm thấy chuyến đi.");
    if (input.route)
      this.itinerary.assertFrozen(reference, {
        input: input.route,
      } as PreparedTrip);
    const routeChanged = this.itinerary.routeChanged(
      reference,
      input.route
        ? { ...input.route, departureTime: input.departureTime }
        : undefined,
    );
    const prepared =
      input.route && routeChanged
        ? await this.publication.prepare(ownerId, {
            ...input.route,
            bookingPointPolicy: reference.bookingPointPolicy ?? undefined,
            departureTime: input.departureTime,
          })
        : rebasePreparedTrip(
            await this.itinerary.preparedFromTrip(reference),
            input.departureTime,
          );
    return this.db.transaction(async (m) => {
      const trip = await this.locked(m, ownerId, input.tripId);
      this.checkRevision(trip, input.expectedRevision);
      if (trip.status !== TripStatus.PUBLISHED)
        throw new ConflictException(
          "Chỉ sửa lộ trình hoặc giờ trước khi bắt đầu chuyến.",
        );
      trip.pricing = reference.pricing;
      this.itinerary.assertFrozen(trip, prepared);
      const policy = await this.publication.assertReady(
        m,
        ownerId,
        prepared,
        trip.id,
      );
      await this.assertEditWindow(
        m,
        trip,
        input.departureTime,
        policy.tripEditCutoffMinutes,
      );
      return this.previewValue(
        trip,
        input,
        await this.activeBookings(m, trip.id),
        policy.tripScheduleChangeToleranceMinutes,
        this.digest(prepared.input),
        routeChanged,
      );
    });
  }
  async changeTrip(
    ownerId: string,
    input: ChangeTripInput,
  ): Promise<TripChangeResult> {
    const fingerprint = this.digest([
      input.tripId,
      input.expectedRevision,
      input.departureTime.toISOString(),
      input.route ?? null,
      input.previewFingerprint,
      Boolean(input.confirmReplacement),
      input.explanation?.trim() ?? "",
    ]);
    // Replay before Directions/eligibility work, including after the old trip is canceled.
    const previous = await this.db.getRepository(TripChange).findOne({
      where: { actorId: ownerId, clientRequestId: input.clientRequestId },
    });
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        throw new ConflictException(
          "Mã yêu cầu đã được dùng cho thay đổi khác.",
        );
      return this.result(previous);
    }
    const reference = await this.trips.findTripById(input.tripId);
    if (reference.driverId !== ownerId)
      throw new NotFoundException("Không tìm thấy chuyến đi.");
    if (input.route)
      this.itinerary.assertFrozen(reference, {
        input: input.route,
      } as PreparedTrip);
    const routeChanged = this.itinerary.routeChanged(
      reference,
      input.route
        ? { ...input.route, departureTime: input.departureTime }
        : undefined,
    );
    const prepared =
      input.route && routeChanged
        ? await this.publication.prepare(ownerId, {
            ...input.route,
            bookingPointPolicy: reference.bookingPointPolicy ?? undefined,
            departureTime: input.departureTime,
          })
        : rebasePreparedTrip(
            await this.itinerary.preparedFromTrip(reference),
            input.departureTime,
          );
    const outcome = await this.db.transaction(async (m) => {
      const prior = await this.prior(
        m,
        ownerId,
        input.clientRequestId,
        fingerprint,
      );
      if (prior)
        return {
          result: this.result(prior),
          created: [],
          cleanup: [],
          schedule: undefined,
        };
      const trip = await this.locked(m, ownerId, input.tripId);
      this.checkRevision(trip, input.expectedRevision);
      if (trip.status !== TripStatus.PUBLISHED)
        throw new ConflictException(
          "Chỉ sửa lộ trình hoặc giờ trước khi bắt đầu chuyến.",
        );
      trip.pricing = reference.pricing;
      this.itinerary.assertFrozen(trip, prepared);
      const policy = await this.publication.assertReady(
        m,
        ownerId,
        prepared,
        trip.id,
      );
      const bookings = await this.activeBookings(m, trip.id);
      await this.assertEditWindow(
        m,
        trip,
        input.departureTime,
        policy.tripEditCutoffMinutes,
      );
      const preview = this.previewValue(
        trip,
        input,
        bookings,
        policy.tripScheduleChangeToleranceMinutes,
        this.digest(prepared.input),
        routeChanged,
      );
      if (preview.previewFingerprint !== input.previewFingerprint)
        throw new ConflictException(
          "Lịch hoặc đặt chỗ đã thay đổi. Vui lòng xem lại trước khi xác nhận.",
        );
      if (preview.requiresReplacement && !input.confirmReplacement)
        throw new BadRequestException(
          "Cần xác nhận hủy các đặt chỗ và tạo chuyến thay thế.",
        );
      const before = await this.auditBefore(m, trip, bookings),
        clock = await this.clock(m),
        created: CreatedNotification[] = [];
      let replacement: Trip | undefined;
      if (preview.requiresReplacement) {
        // Release the old schedule inside this transaction before validating/writing its replacement.
        trip.status = TripStatus.CANCELLED;
        await m.save(Trip, trip);
        replacement = await this.publication.write(
          m,
          ownerId,
          prepared,
          policy,
          'REPLACEMENT',
          undefined,
          trip.walletFeeCollectionEnabled,
        );
        created.push(
          ...(await this.effects.cancelState(
            m,
            trip,
            bookings,
            preview.reasonCode,
            input.explanation?.trim(),
            clock,
            replacement.id,
          )),
        );
        await m.update(
          RecurringTripOccurrence,
          { currentTripId: trip.id },
          { currentTripId: replacement.id },
        );
      } else {
        const delta =
          input.departureTime.getTime() - trip.departureTime.getTime();
        if (!delta)
          throw new BadRequestException("Giờ khởi hành không thay đổi.");
        trip.originalDepartureTime ??= trip.departureTime;
        trip.departureTime = new Date(input.departureTime);
        trip.estimatedArrivalTime = new Date(
          trip.estimatedArrivalTime.getTime() + delta,
        );
        trip.revision = (trip.revision ?? 1) + 1;
        await m.save(Trip, trip);
        await m.query(
          "UPDATE trip_stops SET planned_arrival_time=planned_arrival_time+$2::double precision*interval '1 millisecond',planned_departure_time=planned_departure_time+$2::double precision*interval '1 millisecond' WHERE trip_id=$1",
          [trip.id, delta],
        );
        created.push(
          ...(await this.effects.retimeBookings(
            m,
            trip,
            bookings,
            delta,
            clock,
          )),
        );
      }
      const change = await m.save(
        TripChange,
        m.create(TripChange, {
          tripId: trip.id,
          actorId: ownerId,
          clientRequestId: input.clientRequestId,
          fingerprint,
          revision: trip.revision,
          reasonCode: preview.reasonCode,
          explanation: input.explanation?.trim(),
          beforeValues: before,
          afterValues: {
            ...this.snapshot(replacement ?? trip),
            replacementTripId: replacement?.id,
            notificationIds: created.map((n) => n.id),
          },
          affectedBookingIds: bookings.map((b) => b.id),
          replacementTripId: replacement?.id,
          toleranceMinutes: policy.tripScheduleChangeToleranceMinutes,
        }),
      );
      return {
        result: this.result(change),
        created,
        cleanup: replacement ? bookings : [],
        schedule: replacement ?? trip,
      };
    });
    if (outcome.created.length)
      await this.delivery.enqueueCreated(outcome.created);
    void this.effects.cleanup(outcome.cleanup);
    if (outcome.schedule)
      await this.lifecycle.scheduleTripLifecycleJobs(outcome.schedule, ownerId);
    return outcome.result;
  }
}
