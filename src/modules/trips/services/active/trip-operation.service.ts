import { ChatUpdatesService } from '../../../chat/services/chat-updates.service';
import { recordBookingChatTripStart } from '../../../chat/services/booking-chat-lifecycle';
import { SettingsService } from '../../../settings/services/settings.service';
import { terminateRecurringPriority } from "../recurring/recurring-priority-notifications";
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DataSource } from "typeorm";
import { Trip } from "../../entities/trip.entity";
import { TripStatus } from "../../enums/trip-status.enum";
import { NotificationDeliveryService } from "../../../notifications/services/notification-delivery.service";
import { lifecycleNotificationId } from "../../../notifications/utils/lifecycle-notification-id";
import {
  segmentSummary,
  vietnamNotificationTime,
} from "../../../notifications/services/notification-content";
@Injectable()
export class TripOperationService {
  constructor(
    private readonly db: DataSource,
    private readonly delivery: NotificationDeliveryService,
    private readonly settings: SettingsService,
    private readonly chatUpdates: ChatUpdatesService,
  ) {}
  async start(driverId: string, tripId: string): Promise<Trip> {
    if (process.env.NODE_ENV === "production")
      throw new ConflictException(
        "Chức năng bắt đầu chuyến chưa được mở trong phiên bản này.",
      );
    const { trip, created, chatBookingIds } = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(Trip);
      const trip = await repo.findOne({
        where: { id: tripId },
        lock: { mode: "pessimistic_write" },
      });
      if (!trip || trip.driverId !== driverId)
        throw new NotFoundException("Không tìm thấy chuyến đi.");
      if (trip.status === TripStatus.IN_PROGRESS) return { trip, created: [], chatBookingIds: [] };
      if (trip.status !== TripStatus.PUBLISHED)
        throw new ConflictException("Chuyến đi không thể bắt đầu.");
      const [{ now }] = await manager.query("SELECT clock_timestamp() AS now");
      const clock = new Date(now),
        delta = clock.getTime() - trip.departureTime.getTime();
      if (delta < -15 * 60000 || delta >= 15 * 60000)
        throw new ConflictException(
          "Chỉ bắt đầu từ trước giờ xuất phát 15 phút đến trước mốc trễ 15 phút.",
        );
      trip.status = TripStatus.IN_PROGRESS;
      trip.journeyFarePolicyVersion = 2;
      trip.actualStartedAt = clock;
      await repo.save(trip);
      const { chatMessageRetentionDays } = await this.settings.getAppSettings(manager);
      await recordBookingChatTripStart(manager, trip.id, clock, chatMessageRetentionDays);
      const recurringCreated=await terminateRecurringPriority(manager,trip,this.delivery);
      const passengers: Array<{
        bookingId: string;
        passengerId: string;
        pickupLabel: string;
        dropoffLabel: string;
        plannedPickupTime: Date;
        seatsBooked: number;
      }> = await manager.query(
        `SELECT id AS "bookingId",passenger_id AS "passengerId",pickup_label AS "pickupLabel",dropoff_label AS "dropoffLabel",planned_pickup_time AS "plannedPickupTime",seats_booked AS "seatsBooked" FROM bookings WHERE trip_id=$1 AND status='CONFIRMED'`,
        [trip.id],
      );
      const created = await this.delivery.persist(manager, {
        eventId: lifecycleNotificationId("trip.started", trip.id),
        type: "trip.started",
        tripId: trip.id,
        aggregateVersion: 1,
        messages: [
          ...new Set([driverId, ...passengers.map((p) => p.passengerId)]),
        ].map((recipientId) => {
          const passenger = passengers.find(
            (p) => p.passengerId === recipientId,
          );
          return {
            recipientId,
            title: "Chuyến đi đã bắt đầu",
            body:
              recipientId !== driverId && passenger?.plannedPickupTime
                ? `${segmentSummary(passenger.pickupLabel, passenger.dropoffLabel, passenger.plannedPickupTime, passenger.seatsBooked)} Xe đã bắt đầu di chuyển. Mở chuyến để theo dõi.`
                : `Chuyến khởi hành ${vietnamNotificationTime(trip.departureTime)} đã bắt đầu. Mở chuyến để xem lộ trình và các điểm tiếp theo.`,
          };
        }),
      });
      created.push(...recurringCreated);
      return { trip, created, chatBookingIds: passengers.map(passenger => passenger.bookingId) };
    });
    for (const bookingId of chatBookingIds) this.chatUpdates.notify(bookingId);
    if (created.length) await this.delivery.enqueueCreated(created);
    return trip;
  }
}
