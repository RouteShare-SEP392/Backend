import { Injectable, Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { allocateWalletFee } from '../../driver-fees/engines/wallet-fee.engine';
import { NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';
import { lifecycleNotificationId } from '../../notifications/utils/lifecycle-notification-id';
import { BookingWalletHoldService } from '../../wallets/services/accounts/booking-wallet-hold.service';
import { WalletLedgerService } from '../../wallets/services/accounts/wallet-ledger.service';
import {
  formatRecordedVnd,
  moneyCents,
} from '../engines/finalized-fare.engine';

@Injectable()
export class BookingWalletSettlementService {
  private readonly logger = new Logger(BookingWalletSettlementService.name);

  constructor(
    private readonly ledger: WalletLedgerService,
    private readonly holds: BookingWalletHoldService,
    private readonly notifications: NotificationDeliveryService,
  ) {}

  async previewDriverCredit(
    manager: EntityManager,
    bookingId: string,
    fare: () => Promise<{ totalAmount: string; platformFee: string } | null>,
  ): Promise<string | null> {
    const [hold] = await manager.query(
      `SELECT amount_vnd FROM booking_wallet_holds
       WHERE booking_id = $1 AND released_at IS NULL AND settled_at IS NULL`,
      [bookingId],
    );
    if (!hold) return null;
    const quote = await fare();
    if (!quote) return null;
    const cents = moneyCents(quote.totalAmount);
    const total = cents / 100n;
    if (cents < 0n || cents % 100n !== 0n || total > BigInt(hold.amount_vnd))
      return null;
    return (
      total - allocateWalletFee(quote.platformFee, total).collectedVnd
    ).toString();
  }

  async settle(manager: EntityManager, bookingId: string, at: Date) {
    if (!manager.queryRunner?.isTransactionActive)
      throw new Error(
        'Booking wallet settlement requires an active transaction',
      );
    const [hold] = await manager.query(
      `SELECT h.owner_id, h.amount_vnd, t.driver_id, b.platform_fee, b.total_amount
       FROM booking_wallet_holds h
       JOIN bookings b ON b.id = h.booking_id
       JOIN trips t ON t.id = b.trip_id
       WHERE h.booking_id = $1 AND h.released_at IS NULL AND h.settled_at IS NULL
         AND b.fare_status = 'FINALIZED' AND b.receipt_confirmed_at IS NULL
         AND b.total_amount IS NOT NULL
       FOR UPDATE OF h`,
      [bookingId],
    );
    if (!hold) return null;

    const held = BigInt(hold.amount_vnd);
    const totalCents = moneyCents(hold.total_amount);
    const collected = totalCents / 100n;
    if (collected <= 0n || collected > held || totalCents % 100n !== 0n) {
      const released = await this.holds.release(manager, bookingId);
      if (totalCents === 0n) return { paid: false, notices: [] };
      this.logger.warn(
        `Booking wallet settlement amount mismatch for ${bookingId}`,
      );
      const type = 'wallet.booking_cash_fallback';
      return {
        paid: false,
        notices: await this.notifications.persist(manager, {
          eventId: lifecycleNotificationId(type, bookingId),
          type,
          bookingId,
          aggregateVersion: 1,
          messages: [hold.owner_id, hold.driver_id].map((recipientId) => ({
            recipientId,
            title: 'Chuyến đi chuyển sang thanh toán tiền mặt',
            body: `Đã giải phóng ${formatRecordedVnd(released.toString())}. Cần trả ${formatRecordedVnd(hold.total_amount)} bằng tiền mặt.`,
          })),
        }),
      };
    }

    // Lock both user wallets in database order before applying journal entries.
    await manager.query(
      'SELECT driver_id FROM driver_wallets WHERE driver_id = ANY($1::uuid[]) ORDER BY driver_id FOR UPDATE',
      [[hold.owner_id, hold.driver_id]],
    );
    const { collectedVnd: platform } = allocateWalletFee(
      hold.platform_fee ?? '0',
      collected,
    );
    const net = collected - platform;
    const released = held - collected;
    const passengerWallet = await this.ledger.apply(manager, hold.owner_id, {
      operationId: `booking-wallet-charge:${bookingId}`,
      bookingId,
      availableDeltaVnd: released,
      heldDeltaVnd: -held,
    });
    const driverWallet =
      net > 0n
        ? await this.ledger.apply(manager, hold.driver_id, {
            operationId: `booking-wallet-credit:${bookingId}`,
            bookingId,
            availableDeltaVnd: net,
            heldDeltaVnd: 0n,
          })
        : null;
    await manager.query(
      `INSERT INTO booking_wallet_settlements
       (booking_id, driver_id, collected_vnd, driver_credit_vnd, platform_credit_vnd, released_vnd, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        bookingId,
        hold.driver_id,
        collected.toString(),
        net.toString(),
        platform.toString(),
        released.toString(),
        at,
      ],
    );
    await manager.query(
      'UPDATE booking_wallet_holds SET settled_at = $2 WHERE booking_id = $1',
      [bookingId, at],
    );
    await manager.query(
      `UPDATE bookings SET receipt_method = 'WALLET', receipt_confirmed_at = $2,
       receipt_confirmed_amount = total_amount, receipt_confirmed_by = $3 WHERE id = $1`,
      [bookingId, at, hold.driver_id],
    );

    const type = 'wallet.booking_settled';
    return {
      paid: true,
      notices: await this.notifications.persist(manager, {
        eventId: lifecycleNotificationId(type, bookingId),
        type,
        bookingId,
        aggregateVersion: 1,
        messages: [
          {
            recipientId: hold.owner_id,
            title: 'Đã thanh toán qua Ví RouteShare',
            body: `Đã trả ${formatRecordedVnd(collected.toString())}. Đã giải phóng ${formatRecordedVnd(released.toString())}. Số dư khả dụng sau giao dịch ${formatRecordedVnd(passengerWallet.availableVnd.toString())}.`,
          },
          ...(driverWallet
            ? [
                {
                  recipientId: hold.driver_id,
                  title: 'Đã nhận tiền chuyến qua ví',
                  body: `Đã cộng ${formatRecordedVnd(net.toString())}. Số dư khả dụng sau giao dịch ${formatRecordedVnd(driverWallet.availableVnd.toString())}.`,
                },
              ]
            : []),
        ],
      }),
    };
  }
}
