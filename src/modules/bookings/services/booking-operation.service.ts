import { BookingReceiptService } from "./booking-receipt.service";
import { passZeroWait } from './journey/zero-wait';
import { closeBookingChat } from '../../chat/services/booking-chat-lifecycle';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import {
  BookingOperationContextService,
  OperationContext,
} from "./booking-operation-context.service";
import { BoardingCodeService } from "./boarding-code.service";
import {
  NotificationDeliveryService,
  CreatedNotification,
} from "../../notifications/services/notification-delivery.service";
import { lifecycleNotificationId } from "../../notifications/utils/lifecycle-notification-id";
import { segmentSummary } from "../../notifications/services/notification-content";
import { BOOKING_EVENTS } from "../events/booking-event.constants";
import { JourneyFareService } from "./journey-fare.service";
import { formatRecordedVnd } from "../engines/finalized-fare.engine";
import { BookingWalletHoldService } from "../../wallets/services/accounts/booking-wallet-hold.service";
import { BookingWalletSettlementService } from "./booking-wallet-settlement.service";
import { allocateWalletFee } from "../../driver-fees/engines/wallet-fee.engine";
import { moneyCents } from "../engines/finalized-fare.engine";
@Injectable()
export class BookingOperationService {
  constructor(
    private readonly db: DataSource,
    private readonly context: BookingOperationContextService,
    private readonly codes: BoardingCodeService,
    private readonly delivery: NotificationDeliveryService,
    private readonly fares?: JourneyFareService,
    private readonly walletHolds?: BookingWalletHoldService,
    private readonly walletSettlement?: BookingWalletSettlementService,
    private readonly receipts?: BookingReceiptService,
  ) {}

  async dropoffCashDue(actor: string, id: string): Promise<string | null> {
    return this.db.transaction(async (m) => {
      const c = await this.context.locked(m, actor, id);
      this.context.assertActive(c);
      if (c.trip.journey_fare_policy_version !== 2) return null;
      if (!c.events.some(e => e.event_type === "BOARD"))
        throw new ConflictException("Cần xác nhận đón khách trước.");
      await this.context.requireNext(m, c, "DROPOFF");
      const { allocation } = await this.fares!.calculate(m, id, {
        tripLegId: c.booking.dropoff_trip_leg_id,
        fraction: c.booking.dropoff_fraction,
      }, "NORMAL");
      const credit = await this.walletSettlement!.previewDriverCredit(m, id, async () => allocation);
      return credit == null ? allocation.totalAmount : "0";
    });
  }

  async walletDropoffCredit(actor: string, id: string): Promise<string | null> {
    return this.db.transaction(async (manager) => {
      const context = await this.context.locked(manager, actor, id);
      const [hold] = await manager.query(
        `SELECT h.amount_vnd, h.released_at, s.driver_credit_vnd
         FROM booking_wallet_holds h
         LEFT JOIN booking_wallet_settlements s ON s.booking_id = h.booking_id
         WHERE h.booking_id = $1`,
        [id],
      );
      if (hold?.driver_credit_vnd != null) return String(hold.driver_credit_vnd);
      if (!hold || hold.released_at || !this.fares ||
          !context.events.some((event) => event.event_type === 'BOARD') ||
          context.events.some((event) => event.event_type === 'ALIGHT')) return null;
      const { allocation } = await this.fares.calculate(manager, id, {
        tripLegId: context.booking.dropoff_trip_leg_id,
        fraction: context.booking.dropoff_fraction,
      }, 'NORMAL');
      const total = moneyCents(allocation.totalAmount) / 100n;
      if (total > BigInt(hold.amount_vnd)) return null;
      return (total - allocateWalletFee(allocation.platformFee, total).collectedVnd).toString();
    });
  }

  async getCode(actor: string, id: string): Promise<string> {
    return this.db.transaction(async (m) => {
      const c = await this.context.locked(m, actor, id, "PASSENGER");
      this.context.assertActive(c);
      if (c.events.length)
        throw new ConflictException("Đặt chỗ không còn cần mã đón.");
      await this.codes.consumeIssueQuota(actor);
      return this.codes.issue(id);
    });
  }
  async arrive(actor: string, id: string): Promise<boolean> {
    let notices: CreatedNotification[] = [];
    await this.db.transaction(async (m) => {
      const c = await this.context.locked(m, actor, id);
      this.context.assertActive(c);
      if (c.booking.arrived_at) return;
      if (c.events.length) throw new ConflictException("Khách đã được đón.");
      await this.context.requireNext(m, c, "PICKUP");
      const p = await this.context.proximity(
        m,
        c.trip.id,
        c.booking.plat,
        c.booking.plon,
        c.booking.pickup_trip_leg_id,
        c.booking.pickup_fraction,
      );
      await m.query(
        `UPDATE bookings SET arrived_at=$2,arrival_location=ST_SetSRID(ST_MakePoint($3,$4),4326),arrival_sampled_at=$5,arrival_accuracy_meters=$6,arrival_evidence_expires_at=$2::timestamptz+interval '30 days' WHERE id=$1`,
        [id, c.clock, p.longitude, p.latitude, p.sampledAt, p.accuracyMeters],
      );
      notices = await this.notify(
        m,
        c,
        BOOKING_EVENTS.ARRIVED,
        "Xe đã đến điểm đón",
        "Đã ghi nhận đến điểm đón",
      );
    });
    await this.delivery.enqueueCreated(notices);
    return true;
  }
  async board(actor: string, id: string, code: string): Promise<boolean> {
    let generation: string | undefined;
    let notices: CreatedNotification[] = [];
    await this.db.transaction(async (m) => {
      const c = await this.context.locked(m, actor, id);
      if (c.events.some((e) => e.event_type === "BOARD")) return;
      this.context.assertActive(c);
      if (!c.booking.arrived_at)
        throw new ConflictException("Cần xác nhận đã đến điểm đón trước.");
      const stop = await this.context.requireNext(m, c, "PICKUP");
      const p = await this.context.proximity(
        m,
        c.trip.id,
        c.booking.plat,
        c.booking.plon,
        c.booking.pickup_trip_leg_id,
        c.booking.pickup_fraction,
      );
      generation = await this.codes.verify(id, code);
      await m.query(
        `INSERT INTO booking_stop_events(booking_id,trip_leg_id,route_fraction,location,event_type,occurred_at,created_by,gps_sampled_at,gps_accuracy_meters,evidence_expires_at)
    VALUES($1,$2,$3,ST_SetSRID(ST_MakePoint($4,$5),4326),'BOARD',$6,$7,$8,$9,$6::timestamptz+interval '30 days')`,
        [
          id,
          c.booking.pickup_trip_leg_id,
          c.booking.pickup_fraction,
          p.longitude,
          p.latitude,
          c.clock,
          actor,
          p.sampledAt,
          p.accuracyMeters,
        ],
      );
      if (stop) await passZeroWait(m, c.trip.id, actor, stop, c.clock);
      notices = await this.notify(
        m,
        c,
        BOOKING_EVENTS.BOARDED,
        "Đã đón bạn",
        "Đã xác nhận đón khách",
      );
    });
    if (generation) await this.codes.invalidate(id, generation);
    await this.delivery.enqueueCreated(notices);
    return true;
  }
  async alight(actor: string, id: string, expectedCash?: string): Promise<boolean> {
    let notices: CreatedNotification[] = [];
    await this.db.transaction(async (m) => {
      const c = await this.context.locked(m, actor, id);
      if (c.events.some((e) => e.event_type === "ALIGHT")) return;
      this.context.assertActive(c);
      if (!c.events.some((e) => e.event_type === "BOARD"))
        throw new ConflictException("Cần xác nhận đón khách trước.");
      const stop = await this.context.requireNext(m, c, "DROPOFF");
      const p = await this.context.proximity(
        m,
        c.trip.id,
        c.booking.dlat,
        c.booking.dlon,
        c.booking.dropoff_trip_leg_id,
        c.booking.dropoff_fraction,
      );
      await m.query(
        `INSERT INTO booking_stop_events(booking_id,trip_leg_id,route_fraction,location,event_type,occurred_at,created_by,gps_sampled_at,gps_accuracy_meters,evidence_expires_at)
    VALUES($1,$2,$3,ST_SetSRID(ST_MakePoint($4,$5),4326),'ALIGHT',$6,$7,$8,$9,$6::timestamptz+interval '30 days')`,
        [
          id,
          c.booking.dropoff_trip_leg_id,
          c.booking.dropoff_fraction,
          p.longitude,
          p.latitude,
          c.clock,
          actor,
          p.sampledAt,
          p.accuracyMeters,
        ],
      );
      await closeBookingChat(m, id, c.clock, 'GRACE');
      await m.query(
        "INSERT INTO review_invitations(booking_id,recipient_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [id, c.booking.passenger_id],
      );
      const settlement =
        c.trip.journey_fare_policy_version === 2
          ? await this.fares!.finalizeAtAlight(
              m,
              id,
              c.clock,
              {
                tripLegId: c.booking.dropoff_trip_leg_id,
                fraction: c.booking.dropoff_fraction,
              },
              "NORMAL",
            )
          : undefined;
      const wallet = settlement ? await this.walletSettlement?.settle(m, id, c.clock) : null;
      const cashDue = wallet?.paid ? 0n : moneyCents(settlement?.totalAmount ?? "0");
      if (expectedCash != null && (!settlement || !/^\d+(?:\.\d{1,2})?$/.test(expectedCash) ||
          moneyCents(expectedCash) !== cashDue))
        throw new ConflictException("Số tiền đã thay đổi. Vui lòng mở lại xác nhận trả khách.");
      const collect = expectedCash != null && cashDue > 0n;
      if (stop) await passZeroWait(m, c.trip.id, actor, stop, c.clock);
      notices = await this.notify(
        m,
        c,
        BOOKING_EVENTS.ALIGHTED,
        "Đã xuống xe tại điểm trả đã đặt",
        "Đã trả khách tại điểm đã đặt",
        wallet?.paid
          ? "Đã thanh toán qua Ví RouteShare."
          : collect ? `Đã thanh toán tiền mặt: ${formatRecordedVnd(settlement!.totalAmount!)}.`
          : settlement?.totalAmount != null
          ? Number(settlement.totalAmount) === 0
            ? "Không cần thanh toán."
            : `Cần trả: ${formatRecordedVnd(settlement.totalAmount)}.`
          : "",
      );
      notices.push(...(wallet?.notices ?? []));
      if (collect) {
        const receipt = await this.receipts!.collectCash(m, actor, id);
        notices.push(...receipt.notices);
      }
    });
    await this.codes.invalidate(id);
    await this.delivery.enqueueCreated(notices);
    return true;
  }
  async reportAbsence(
    actor: string,
    id: string,
    explanation?: string,
  ): Promise<boolean> {
    if (explanation && explanation.trim().length > 200)
      throw new BadRequestException("Lý do tối đa 200 ký tự.");
    let notices: CreatedNotification[] = [];
    await this.db.transaction(async (m) => {
      const c = await this.context.locked(m, actor, id);
      if (c.booking.status === "CANCELLED") {
        const [b] = await m.query(
          "SELECT cancellation_reason_code FROM bookings WHERE id=$1",
          [id],
        );
        if (b?.cancellation_reason_code === "PASSENGER_ABSENCE_REPORTED")
          return;
      }
      this.context.assertActive(c);
      if (
        c.events.length ||
        !c.booking.arrived_at ||
        c.clock < new Date(c.booking.planned_pickup_time)
      )
        throw new ConflictException(
          "Chỉ ghi nhận chưa gặp khách sau khi đã đến điểm đón và đến giờ hẹn.",
        );
      const stop = await this.context.requireNext(m, c, "PICKUP");
      await this.context.proximity(
        m,
        c.trip.id,
        c.booking.plat,
        c.booking.plon,
        c.booking.pickup_trip_leg_id,
        c.booking.pickup_fraction,
      );
      await m.query(
        `UPDATE bookings SET status='CANCELLED',cancelled_at=$2,cancelled_by=$3,cancellation_reason_code='PASSENGER_ABSENCE_REPORTED',cancellation_explanation=$4,fare_status='FINALIZED',base_amount=0,total_amount=0,discount_amount=0,platform_fee=0,driver_earnings=0 WHERE id=$1`,
        [id, c.clock, actor, explanation?.trim() || null],
      );
      await this.walletHolds?.release(m, id);
      await closeBookingChat(m, id, c.clock, 'IMMEDIATE');
      if (stop) await passZeroWait(m, c.trip.id, actor, stop, c.clock);
      notices = await this.notify(
        m,
        c,
        BOOKING_EVENTS.ABSENCE_REPORTED,
        "Tài xế báo chưa gặp bạn",
        "Đã ghi nhận chưa gặp khách",
        "Đặt chỗ đã đóng, không tính phí hành trình. Đây là ghi nhận, chưa phải kết luận lỗi của khách.",
      );
    });
    await this.codes.invalidate(id);
    await this.delivery.enqueueCreated(notices);
    return true;
  }
  private async notify(
    m: EntityManager,
    c: OperationContext,
    type: string,
    passengerTitle: string,
    driverTitle: string,
    suffix = "",
  ): Promise<CreatedNotification[]> {
    const [row] = await m.query(
      "WITH changed AS (UPDATE bookings SET transition_version=transition_version+1 WHERE id=$1 RETURNING transition_version) SELECT * FROM changed",
      [c.booking.id],
    );
    const body =
      `${segmentSummary(c.booking.pickup_label, c.booking.dropoff_label, c.booking.planned_pickup_time, c.booking.seats_booked)} ${suffix}`.trim();
    return this.delivery.persist(m, {
      eventId: lifecycleNotificationId(type, c.booking.id),
      type,
      bookingId: c.booking.id,
      aggregateVersion: row.transition_version,
      messages: [
        { recipientId: c.booking.passenger_id, title: passengerTitle, body },
        { recipientId: c.trip.driver_id, title: driverTitle, body },
      ],
    });
  }
}
