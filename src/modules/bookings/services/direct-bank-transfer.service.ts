import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { DataSource } from "typeorm";
import {
  ReceivingAccountDto,
  ReceivingAccountInput,
} from "../dto/direct-bank-transfer.dto";
import { moneyCents } from "../engines/finalized-fare.engine";
import { buildVietQr } from "../engines/vietqr.engine";

// Initial supported VietQR banks (NAPAS BINs). Do not accept arbitrary routing IDs.
export const RECEIVING_BANKS = [
  { bin: "970436", name: "Vietcombank" },
  { bin: "970415", name: "VietinBank" },
  { bin: "970418", name: "BIDV" },
  { bin: "970405", name: "Agribank" },
  { bin: "970422", name: "MB" },
  { bin: "970407", name: "Techcombank" },
  { bin: "970416", name: "ACB" },
  { bin: "970432", name: "VPBank" },
  { bin: "970423", name: "TPBank" },
  { bin: "970403", name: "Sacombank" },
];
const projection = `bank_bin AS "bankBin",account_number AS "accountNumber",account_holder AS "accountHolder"`;
const eligible = `b.fare_status='FINALIZED' AND b.no_payment_reason IS NULL AND b.receipt_confirmed_at IS NULL
  AND b.total_amount > 0 AND b.total_amount=trunc(b.total_amount)
  AND EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='ALIGHT')`;

@Injectable()
export class DirectBankTransferService {
  constructor(private readonly db: DataSource) {}

  async account(actor: string): Promise<ReceivingAccountDto | null> {
    const [row] = await this.db.query(
      `SELECT ${projection},a.enabled FROM driver_receiving_accounts a JOIN driver_profiles p ON p.user_id=a.driver_id
       WHERE a.driver_id=$1 AND p.verification_status='APPROVED'`,
      [actor],
    );
    return row ?? null;
  }

  async save(
    actor: string,
    input: ReceivingAccountInput,
  ): Promise<ReceivingAccountDto> {
    const holder = input.accountHolder.trim();
    if (!holder || !RECEIVING_BANKS.some(({ bin }) => bin === input.bankBin)) {
      throw new BadRequestException(
        "Chọn ngân hàng hỗ trợ và nhập tên chủ tài khoản.",
      );
    }
    const [row] = await this.db.query(
      `WITH saved AS (
        INSERT INTO driver_receiving_accounts(driver_id,bank_bin,account_number,account_holder,enabled)
        SELECT user_id,$2,$3,$4,$5 FROM driver_profiles WHERE user_id=$1 AND verification_status='APPROVED'
        ON CONFLICT (driver_id) DO UPDATE SET bank_bin=excluded.bank_bin, account_number=excluded.account_number,
          account_holder=excluded.account_holder,enabled=excluded.enabled RETURNING *
      ) SELECT ${projection},enabled FROM saved`,
      [actor, input.bankBin, input.accountNumber, holder, input.enabled],
    );
    if (!row)
      throw new ForbiddenException(
        "Chỉ tài xế đã được duyệt mới có thể thiết lập tài khoản nhận tiền.",
      );
    return row;
  }

  async status(actor: string, booking: string) {
    const [row] = await this.db.query(
      `SELECT (d.booking_id IS NOT NULL OR (b.passenger_id=$1 AND coalesce(a.enabled,false)
        AND coalesce(p.verification_status='APPROVED',false))) AS available,d.reference
       FROM bookings b JOIN trips t ON t.id=b.trip_id
       LEFT JOIN booking_transfer_destinations d ON d.booking_id=b.id
       LEFT JOIN driver_receiving_accounts a ON a.driver_id=t.driver_id
       LEFT JOIN driver_profiles p ON p.user_id=t.driver_id
       WHERE b.id=$2 AND (b.passenger_id=$1 OR t.driver_id=$1) AND ${eligible}`,
      [actor, booking],
    );
    return row ?? { available: false };
  }

  async open(actor: string, booking: string) {
    return this.db.transaction(async (m) => {
      const [row] = await m.query(
        `SELECT t.driver_id,b.total_amount FROM bookings b JOIN trips t ON t.id=b.trip_id
         WHERE b.id=$2 AND b.passenger_id=$1 AND ${eligible} FOR UPDATE OF b`,
        [actor, booking],
      );
      if (!row)
        throw new NotFoundException("Đặt chỗ không hỗ trợ chuyển khoản.");
      let [target] = await m.query(
        `SELECT ${projection},reference FROM booking_transfer_destinations WHERE booking_id=$1`,
        [booking],
      );
      if (!target) {
        [target] = await m.query(
          `WITH created AS (
            INSERT INTO booking_transfer_destinations(booking_id,bank_bin,account_number,account_holder,reference)
            SELECT $1,a.bank_bin,a.account_number,a.account_holder,$3 FROM driver_receiving_accounts a
            JOIN driver_profiles p ON p.user_id=a.driver_id
            WHERE a.driver_id=$2 AND a.enabled AND p.verification_status='APPROVED' RETURNING *
          ) SELECT ${projection},reference FROM created`,
          [
            booking,
            row.driver_id,
            "RS" + randomBytes(8).toString("hex").toUpperCase(),
          ],
        );
      }
      if (!target)
        throw new NotFoundException("Tài xế chưa bật nhận chuyển khoản.");
      const amount = (moneyCents(row.total_amount) / 100n).toString();
      return {
        bankBin: target.bankBin,
        bankName:
          RECEIVING_BANKS.find(({ bin }) => bin === target.bankBin)?.name ??
          target.bankBin,
        accountNumber: target.accountNumber,
        accountHolder: target.accountHolder,
        amount,
        reference: target.reference,
        qrPayload: buildVietQr(
          target.bankBin,
          target.accountNumber,
          amount,
          target.reference,
        ),
      };
    });
  }
}
