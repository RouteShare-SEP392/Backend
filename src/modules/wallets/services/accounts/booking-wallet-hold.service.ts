import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { WalletLedgerService } from './wallet-ledger.service';

@Injectable()
export class BookingWalletHoldService {
  constructor(private readonly ledger: WalletLedgerService) {}

  async reserve(
    manager: EntityManager,
    bookingId: string,
    ownerId: string,
    amount: bigint,
  ): Promise<void> {
    this.requireTransaction(manager);
    if (amount < 0n)
      throw new BadRequestException('Số xu tạm giữ không hợp lệ.');

    const [created] = await manager.query(
      `INSERT INTO booking_wallet_holds (booking_id, owner_id, amount_vnd)
       VALUES ($1, $2, $3) ON CONFLICT (booking_id) DO NOTHING RETURNING booking_id`,
      [bookingId, ownerId, amount.toString()],
    );
    if (!created) {
      const [existing] = await manager.query(
        'SELECT owner_id, amount_vnd FROM booking_wallet_holds WHERE booking_id = $1',
        [bookingId],
      );
      if (
        existing?.owner_id !== ownerId ||
        BigInt(existing.amount_vnd) !== amount
      )
        throw new ConflictException('Khoản tạm giữ đặt chỗ không khớp.');
      return;
    }
    if (amount === 0n) return;
    await this.ledger.apply(manager, ownerId, {
      operationId: `booking-hold:${bookingId}`,
      bookingId,
      availableDeltaVnd: -amount,
      heldDeltaVnd: amount,
    });
  }

  async release(
    manager: EntityManager,
    bookingId: string,
    newPickupAt?: Date,
  ): Promise<bigint> {
    this.requireTransaction(manager);
    const result = await manager.query(
      `WITH released AS (
         UPDATE booking_wallet_holds SET released_at = clock_timestamp()
         WHERE booking_id = $1 AND released_at IS NULL AND settled_at IS NULL
           AND ($2::timestamptz IS NULL OR
             (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <>
             ($2::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
         RETURNING owner_id, amount_vnd
       )
       SELECT owner_id, amount_vnd FROM released`,
      [bookingId, newPickupAt ?? null],
    );
    const [hold] = result;
    if (!hold) return 0n;
    const amount = BigInt(hold.amount_vnd);
    if (amount === 0n) return 0n;
    await this.ledger.apply(manager, hold.owner_id, {
      operationId: `booking-release:${bookingId}`,
      bookingId,
      availableDeltaVnd: amount,
      heldDeltaVnd: -amount,
    });
    return amount;
  }

  private requireTransaction(manager: EntityManager): void {
    if (!manager.queryRunner?.isTransactionActive) {
      throw new Error('Booking wallet holds require an active transaction');
    }
  }
}
