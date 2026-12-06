import { closeBookingChat } from '../../chat/services/booking-chat-lifecycle';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "crypto";
import { DataSource, EntityManager } from "typeorm";
import {
  BookingOperationContextService,
  OperationContext,
} from "./booking-operation-context.service";
import { JourneyFareService } from "./journey-fare.service";
import { BoardingCodeService } from "./boarding-code.service";
import { ActiveItineraryService } from "../../trips/services/active/active-itinerary.service";
import {
  NotificationDeliveryService,
  CreatedNotification,
} from "../../notifications/services/notification-delivery.service";
import { lifecycleNotificationId } from "../../notifications/utils/lifecycle-notification-id";
import { segmentSummary } from "../../notifications/services/notification-content";
import { EarlyDropoffQuoteDto } from "../dto/booking-settlement.dto";
import { formatRecordedVnd, moneyCents, moneyText } from "../engines/finalized-fare.engine";
import { BOOKING_EVENTS } from "../events/booking-event.constants";
import { BookingWalletSettlementService } from "./booking-wallet-settlement.service";
import { BookingCollectionState } from "../enums/booking-collection-state.enum";

@Injectable()
export class EarlyDropoffService {
  constructor(
    private readonly db: DataSource,
    private readonly context: BookingOperationContextService,
    private readonly fares: JourneyFareService,
    private readonly delivery: NotificationDeliveryService,
    private readonly itinerary: ActiveItineraryService,
    private readonly codes: BoardingCodeService,
    private readonly walletSettlement?: BookingWalletSettlementService,
  ) {}

  async propose(
    actorId: string,
    bookingId: string,
    point: { latitude: number; longitude: number },
    reason?: string,
  ): Promise<EarlyDropoffQuoteDto> {
    if (
      !Number.isFinite(point.latitude) ||
      !Number.isFinite(point.longitude) ||
      Math.abs(point.latitude) > 90 ||
      Math.abs(point.longitude) > 180 ||
      (reason?.trim().length ?? 0) > 200
    )
      throw new BadRequestException("Điểm xuống hoặc ghi chú không hợp lệ.");
    const result = await this.db.transaction(async (m) => {
      const c = await this.context.locked(m, actorId, bookingId, "PARTY");
      this.eligible(c);
      const p = await this.context.proximity(
        m,
        c.trip.id,
        point.latitude,
        point.longitude,
      );
      const position = {
        tripLegId: p.routeLegId,
        fraction: p.fraction.toFixed(9),
      };
      await this.context.assertForwardPosition(m,c.trip.id,position);
      const calculation = await this.fares.calculate(
        m,
        bookingId,
        position,
        "EARLY",
      );
      this.validatePosition(calculation.input, position);
      await this.checkNext(m, c, p.routeMeters);
      const revision = this.revision(calculation);
      const remaining = moneyText(
        calculation.allocation.assignments
          .filter((a) => a.forward)
          .reduce((sum, a) => sum + moneyCents(a.baseAmount), 0n),
      );
      await m.query(
        "UPDATE booking_early_dropoff_quotes SET superseded_at=clock_timestamp() WHERE booking_id=$1 AND completed_at IS NULL AND superseded_at IS NULL",
        [bookingId],
      );
      const [quote] = await m.query(
        `INSERT INTO booking_early_dropoff_quotes(trip_id,booking_id,proposed_by,trip_leg_id,route_fraction,location,reason,revision,total_amount,remaining_obligation_amount) VALUES($1,$2,$3,$4,$5,ST_SetSRID(ST_MakePoint($6,$7),4326),$8,$9,$10,$11) RETURNING *,ST_Y(location) AS latitude,ST_X(location) AS longitude`,
        [
          c.trip.id,
          bookingId,
          actorId,
          position.tripLegId,
          position.fraction,
          p.longitude,
          p.latitude,
          reason?.trim() || null,
          revision,
          calculation.allocation.totalAmount,
          remaining,
        ],
      );
      return {
        quote,
        notices: await this.notify(
          m,
          c,
          BOOKING_EVENTS.EARLY_DROPOFF_REQUESTED,
          quote.id,
          "Yêu cầu xuống sớm",
          `Cần trả: ${formatRecordedVnd(quote.total_amount)}. Xác nhận phần đường còn lại đã đặt.`,
        ),
      };
    });
    await this.delivery.enqueueCreated(result.notices);
    return this.output(result.quote);
  }

  async current(
    actorId: string,
    bookingId: string,
  ): Promise<EarlyDropoffQuoteDto | null> {
    return this.db.transaction(async (m) => {
      const c = await this.context.locked(m, actorId, bookingId, "PARTY");
      if (
        c.trip.status !== "IN_PROGRESS" ||
        c.booking.status !== "CONFIRMED" ||
        c.events.some((e) => e.event_type === "ALIGHT")
      )
        return null;
      const [q] = await m.query(
        "SELECT q.*,ST_Y(location) AS latitude,ST_X(location) AS longitude FROM booking_early_dropoff_quotes q WHERE booking_id=$1 AND superseded_at IS NULL AND completed_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 1",
        [bookingId],
      );
      if (!q) return null;
      const quote = this.output(q);
      if (actorId !== c.trip.driver_id || !q.accepted_at || !this.walletSettlement) return quote;
      const walletDriverCreditVnd = await this.walletSettlement.previewDriverCredit(m, bookingId, async () => {
        const calculation = await this.fares.calculate(
          m, bookingId, { tripLegId: q.trip_leg_id, fraction: q.route_fraction }, "EARLY",
        );
        return this.revision(calculation) === q.revision ? calculation.allocation : null;
      });
      return { ...quote, walletDriverCreditVnd };
    });
  }

  async accept(
    actorId: string,
    quoteId: string,
    revision: string,
  ): Promise<EarlyDropoffQuoteDto> {
    const result = await this.db.transaction(async (m) => {
      const { q, c } = await this.locked(m, actorId, quoteId, "PASSENGER");
      this.eligible(c);
      await this.fresh(m, q, revision);
      if (q.accepted_at) return { quote: q, notices: [] };
      const [changed] = await m.query(
        "WITH changed AS (UPDATE booking_early_dropoff_quotes SET accepted_at=clock_timestamp() WHERE id=$1 RETURNING *) SELECT * FROM changed",
        [quoteId],
      );
      return {
        quote: { ...q, ...changed },
        notices: await this.notify(
          m,
          c,
          BOOKING_EVENTS.EARLY_DROPOFF_ACCEPTED,
          quoteId,
          "Đã đồng ý xuống sớm",
          "Khách đã xác nhận chi phí xuống sớm.",
        ),
      };
    });
    await this.delivery.enqueueCreated(result.notices);
    return this.output(result.quote);
  }

  async complete(actorId: string, quoteId: string, revision: string) {
    const result = await this.db.transaction(async (m) => {
      const { q, c } = await this.locked(m, actorId, quoteId, "DRIVER");
      if (q.completed_at) {
        const [b] = await m.query("SELECT * FROM bookings WHERE id=$1", [
          q.booking_id,
        ]);
        return {
          value: this.fares.output(b),
          bookingId: q.booking_id,
          notices: [],
        };
      }
      this.eligible(c);
      if (!q.accepted_at)
        throw new ConflictException("Khách chưa đồng ý xuống sớm.");
      await this.fresh(m, q, revision);
      const p = await this.context.proximity(
        m,
        c.trip.id,
        q.latitude,
        q.longitude,
        q.trip_leg_id,
        q.route_fraction,
      );
      await this.checkNext(m, c, p.routeMeters);
      await m.query(
        `INSERT INTO booking_stop_events(booking_id,trip_leg_id,route_fraction,location,event_type,occurred_at,created_by,gps_sampled_at,gps_accuracy_meters,evidence_expires_at,notes) VALUES($1,$2,$3,ST_SetSRID(ST_MakePoint($4,$5),4326),'ALIGHT',$6,$7,$8,$9,$6::timestamptz+interval '30 days',$10)`,
        [
          q.booking_id,
          q.trip_leg_id,
          q.route_fraction,
          p.longitude,
          p.latitude,
          c.clock,
          actorId,
          p.sampledAt,
          p.accuracyMeters,
          q.reason,
        ],
      );
      await closeBookingChat(m, q.booking_id, c.clock, 'GRACE');
      const value = await this.fares.finalizeAtAlight(
        m,
        q.booking_id,
        c.clock,
        { tripLegId: q.trip_leg_id, fraction: q.route_fraction },
        "EARLY",
      );
      const wallet = await this.walletSettlement?.settle(m, q.booking_id, c.clock);
      await m.query(
        "UPDATE booking_early_dropoff_quotes SET completed_at=$2 WHERE id=$1",
        [quoteId, c.clock],
      );
      await m.query(
        "INSERT INTO review_invitations(booking_id,recipient_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [q.booking_id, c.booking.passenger_id],
      );
      const notices = await this.notify(
        m,
        c,
        BOOKING_EVENTS.ALIGHTED,
        q.booking_id,
        "Đã xuống xe trước điểm trả đã đặt",
        wallet?.paid
          ? "Đã thanh toán qua Ví RouteShare."
          : value.totalAmount == null
          ? ""
          : Number(value.totalAmount) === 0
            ? "Không cần thanh toán."
            : `Cần trả: ${formatRecordedVnd(value.totalAmount)}.`,
      );
      notices.push(...(wallet?.notices ?? []));
      return {
        value: wallet?.paid ? { ...value, collectionState: BookingCollectionState.RECEIVED, receiptConfirmedAt: c.clock } : value,
        bookingId: q.booking_id,
        notices,
      };
    });
    await this.codes.invalidate(result.bookingId);
    await this.delivery.enqueueCreated(result.notices);
    return result.value;
  }

  private async locked(
    m: EntityManager,
    actor: string,
    id: string,
    role: "DRIVER" | "PASSENGER",
  ) {
    const [reference] = await m.query(
      "SELECT booking_id FROM booking_early_dropoff_quotes WHERE id=$1",
      [id],
    );
    if (!reference)
      throw new NotFoundException("Không tìm thấy yêu cầu xuống sớm.");
    const c = await this.context.locked(m, actor, reference.booking_id, role);
    const [q] = await m.query(
      "SELECT q.*,ST_Y(location) AS latitude,ST_X(location) AS longitude FROM booking_early_dropoff_quotes q WHERE id=$1 FOR UPDATE",
      [id],
    );
    if (!q || q.booking_id !== c.booking.id)
      throw new NotFoundException("Không tìm thấy yêu cầu xuống sớm.");
    return { q, c };
  }
  private eligible(c: OperationContext) {
    this.context.assertActive(c);
    if (
      c.trip.journey_fare_policy_version !== 2 ||
      !c.events.some((e) => e.event_type === "BOARD") ||
      c.events.some((e) => e.event_type === "ALIGHT")
    )
      throw new ConflictException("Chưa thể xác nhận xuống sớm.");
  }
  private async fresh(
    m: EntityManager,
    q: Record<string, any>,
    revision: string,
  ) {
    const calculation = await this.fares.calculate(
      m,
      q.booking_id,
      { tripLegId: q.trip_leg_id, fraction: q.route_fraction },
      "EARLY",
    );
    if (
      q.superseded_at ||
      q.revision !== revision ||
      this.revision(calculation) !== revision
    )
      throw new ConflictException("Chi phí đã đổi. Vui lòng xác nhận lại.");
  }
  private revision(
    calculation: Awaited<ReturnType<JourneyFareService["calculate"]>>,
  ) {
    return createHash("sha256")
      .update(
        JSON.stringify({
          input: calculation.input,
          amount: calculation.allocation.totalAmount,
        }),
      )
      .digest("hex");
  }
  private validatePosition(
    input: Awaited<ReturnType<JourneyFareService["calculate"]>>["input"],
    position: { tripLegId: string; fraction: string },
  ) {
    const order = (p: typeof position) =>
      input.legs.find((l) => l.id === p.tripLegId)!.sequenceOrder +
      Number(p.fraction);
    const b = input.bookings.find((b) => b.id === input.targetBookingId)!;
    if (
      order(position) < order(b.pickup) ||
      order(position) >= order(b.dropoff)
    )
      throw new ConflictException("Điểm xuống phải nằm trong chặng đã đặt.");
  }
  private async checkNext(
    m: EntityManager,
    c: OperationContext,
    meters: number,
  ) {
    const next = (
      await this.itinerary.milestones(
        c.trip.id,
        await this.itinerary.legs(c.trip.id, m),
        m,
      )
    )[0];
    if (next && next.routeMeters < meters - 1)
      throw new ConflictException("Cần xử lý điểm trước trên lộ trình.");
  }
  private async notify(
    m: EntityManager,
    c: OperationContext,
    type: string,
    key: string,
    title: string,
    suffix: string,
  ): Promise<CreatedNotification[]> {
    const [row] = await m.query(
      "WITH changed AS (UPDATE bookings SET transition_version=transition_version+1 WHERE id=$1 RETURNING transition_version) SELECT * FROM changed",
      [c.booking.id],
    );
    return this.delivery.persist(m, {
      eventId: lifecycleNotificationId(type, key),
      type,
      bookingId: c.booking.id,
      aggregateVersion: row.transition_version,
      messages: [c.trip.driver_id, c.booking.passenger_id].map(
        (recipientId) => ({
          recipientId,
          title:
            recipientId === c.trip.driver_id
              ? type === BOOKING_EVENTS.ALIGHTED
                ? "Đã trả khách sớm"
                : type === BOOKING_EVENTS.EARLY_DROPOFF_ACCEPTED
                  ? "Khách đồng ý xuống sớm"
                  : title
              : type === BOOKING_EVENTS.EARLY_DROPOFF_REQUESTED
                ? "Xác nhận yêu cầu xuống sớm"
                : title,
          body: `${segmentSummary(c.booking.pickup_label, c.booking.dropoff_label, c.booking.planned_pickup_time, c.booking.seats_booked)} ${suffix}`,
        }),
      ),
    });
  }
  private output(q: Record<string, any>): EarlyDropoffQuoteDto {
    return {
      id: q.id,
      bookingId: q.booking_id,
      revision: q.revision,
      tripLegId: q.trip_leg_id,
      fraction: q.route_fraction,
      totalAmount: q.total_amount,
      remainingObligationAmount: q.remaining_obligation_amount,
      passengerAccepted: !!q.accepted_at,
      latitude: q.latitude == null ? undefined : Number(q.latitude),
      longitude: q.longitude == null ? undefined : Number(q.longitude),
    };
  }
}
