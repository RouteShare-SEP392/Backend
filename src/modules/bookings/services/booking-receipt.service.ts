import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { NotificationDeliveryService } from "../../notifications/services/notification-delivery.service";
import { segmentSummary } from "../../notifications/services/notification-content";
import { lifecycleNotificationId } from "../../notifications/utils/lifecycle-notification-id";
import { BookingSettlementDto } from "../dto/booking-settlement.dto";
import { collectionState } from "../enums/booking-collection-state.enum";
import {
  formatRecordedVnd,
  moneyCents,
} from "../engines/finalized-fare.engine";
import { BOOKING_EVENTS } from "../events/booking-event.constants";
import { recordCollectedBookingFee } from "../../driver-fees/driver-fee-ledger";
import { BookingWalletFeeService } from "../../driver-fees/services/booking-wallet-fee.service";

@Injectable()
export class BookingReceiptService {
  constructor(
    private readonly db: DataSource,
    private readonly delivery: NotificationDeliveryService,
    private readonly walletFee: BookingWalletFeeService,
  ) {}
  confirm(actorId: string, bookingId: string): Promise<BookingSettlementDto> {
    return this.change(actorId, bookingId);
  }
  confirmTransfer(
    actorId: string,
    bookingId: string,
  ): Promise<BookingSettlementDto> {
    return this.change(actorId, bookingId, undefined, true);
  }
  reportUnpaid(
    actorId: string,
    bookingId: string,
    note?: string,
  ): Promise<BookingSettlementDto> {
    return this.change(actorId, bookingId, note?.trim() ?? "");
  }
  private async change(
    actorId: string,
    bookingId: string,
    report?: string,
    transfer = false,
  ): Promise<BookingSettlementDto> {
    if (report !== undefined && report.length > 200)
      throw new BadRequestException("Ghi chú tối đa 200 ký tự.");
    const result = await this.db.transaction((m) =>
      this.record(m, actorId, bookingId, report, transfer),
    );
    await this.delivery.enqueueCreated(result.notices);
    return result.value;
  }

  collectCash(m: EntityManager, actorId: string, bookingId: string) {
    return this.record(m, actorId, bookingId);
  }

  private async record(
    m: EntityManager,
    actorId: string,
    bookingId: string,
    report?: string,
    transfer = false,
  ) {
    const [trip] = await m.query(
      `SELECT id,driver_id,status,wallet_fee_collection_enabled FROM trips WHERE id=(SELECT trip_id FROM bookings WHERE id=$1) FOR UPDATE`,
      [bookingId],
    );
    if (!trip || trip.driver_id !== actorId)
      throw new NotFoundException("Không tìm thấy đặt chỗ.");
    const [b] = await m.query(
      `SELECT b.*,EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='ALIGHT') AS alighted FROM bookings b WHERE b.id=$1 FOR UPDATE`,
      [bookingId],
    );
    if (!b || b.trip_id !== trip.id)
      throw new NotFoundException("Không tìm thấy đặt chỗ.");
    if (
      b.fare_status !== "FINALIZED" ||
      !b.alighted ||
      b.no_payment_reason ||
      b.total_amount == null ||
      moneyCents(b.total_amount) === 0n
    )
      throw new ConflictException("Đặt chỗ không cần xác nhận thu tiền.");
    const output = (row: typeof b): BookingSettlementDto => ({
      bookingId: row.id,
      fareStatus: row.fare_status,
      totalAmount: row.total_amount,
      collectionState: collectionState(row),
      receiptConfirmedAt: row.receipt_confirmed_at,
      exemptionReason: row.no_payment_reason,
    });
    if (
      b.receipt_confirmed_at ||
      (report !== undefined && b.unpaid_reported_at)
    ) {
      if (transfer && b.receipt_method !== "BANK_TRANSFER")
        throw new ConflictException(
          "Đặt chỗ đã được xác nhận bằng phương thức khác.",
        );
      return { value: output(b), notices: [] };
    }
    if (transfer) {
      const [destination] = await m.query(
        `SELECT booking_id FROM booking_transfer_destinations WHERE booking_id=$1`,
        [bookingId],
      );
      if (
        !destination ||
        moneyCents(b.total_amount) <= 0n ||
        moneyCents(b.total_amount) % 100n !== 0n
      )
        throw new ConflictException(
          "Đặt chỗ không có mã chuyển khoản hợp lệ.",
        );
    }
    const [changed] =
      report === undefined
        ? await m.query(
            `WITH changed AS (UPDATE bookings SET receipt_confirmed_at=clock_timestamp(),receipt_confirmed_by=$2,receipt_confirmed_amount=total_amount,receipt_method=$3,transition_version=transition_version+1 WHERE id=$1 RETURNING *) SELECT * FROM changed`,
            [bookingId, actorId, transfer ? "BANK_TRANSFER" : "CASH"],
          )
        : await m.query(
            `WITH changed AS (UPDATE bookings SET unpaid_reported_at=clock_timestamp(),unpaid_reported_by=$2,unpaid_report_note=$3,transition_version=transition_version+1 WHERE id=$1 RETURNING *) SELECT * FROM changed`,
            [bookingId, actorId, report],
          );
    if (report === undefined) {
      if (trip.wallet_fee_collection_enabled) {
        await this.walletFee.collect(
          m,
          actorId,
          bookingId,
          b.platform_fee ?? "0",
        );
      } else {
        await recordCollectedBookingFee(m, actorId, bookingId);
      }
    }
    const type =
      report === undefined
        ? BOOKING_EVENTS.RECEIPT_CONFIRMED
        : BOOKING_EVENTS.UNPAID_REPORTED;
    const amount = formatRecordedVnd(changed.total_amount);
    const notices = await this.delivery.persist(m, {
      eventId: lifecycleNotificationId(type, bookingId),
      type,
      bookingId,
      aggregateVersion: changed.transition_version,
      messages: [actorId, b.passenger_id].map((recipientId) => ({
        recipientId,
        title:
          recipientId === actorId
            ? report === undefined
              ? "Đã thu tiền"
              : "Đã báo chưa thu"
            : report === undefined
              ? "Đã thanh toán"
              : "Chưa xác nhận thanh toán",
        body: `${segmentSummary(b.pickup_label, b.dropoff_label, b.planned_pickup_time, b.seats_booked)} ${report === undefined ? "Đã thu" : "Cần trả"}: ${amount}.`,
      })),
    });
    return { value: output(changed), notices };
  }
}
