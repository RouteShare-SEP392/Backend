import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { allocateWalletFee } from '../engines/wallet-fee.engine';
import { WalletLedgerService } from '../../wallets/services/accounts/wallet-ledger.service';

@Injectable()
export class BookingWalletFeeService {
  constructor(private readonly ledger: WalletLedgerService) {}
  async collect(
    manager: EntityManager,
    driverId: string,
    bookingId: string,
    originalFee: string,
  ): Promise<void> {
    const [wallet] = await manager.query(
      'SELECT available_vnd FROM driver_wallets WHERE driver_id = $1 FOR UPDATE',
      [driverId],
    );
    if (!wallet) throw new Error('Wallet missing for wallet-enabled trip');

    const { dueVnd, collectedVnd } = allocateWalletFee(
      originalFee,
      BigInt(wallet.available_vnd),
    );
    if (dueVnd === 0n) return;

    const inserted = await manager.query(
      `INSERT INTO driver_wallet_fee_receivables
       (booking_id, driver_id, original_fee_vnd, due_vnd, collected_vnd)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (booking_id) DO NOTHING RETURNING booking_id`,
      [
        bookingId,
        driverId,
        originalFee,
        dueVnd.toString(),
        collectedVnd.toString(),
      ],
    );
    if (!inserted.length) return;

    const operationId = `booking-fee:${bookingId}`;
    if (collectedVnd > 0n) {
      await this.ledger.apply(manager, driverId, {
        operationId,
        bookingId,
        availableDeltaVnd: -collectedVnd,
        heldDeltaVnd: 0n,
      });
    }
    await manager.query(
      `INSERT INTO driver_wallet_outbox (event_id, event_type, payload)
     VALUES ($1, 'BOOKING_WALLET_FEE_RECORDED', $2::jsonb)`,
      [
        operationId,
        JSON.stringify({
          bookingId,
          driverId,
          dueVnd: dueVnd.toString(),
          collectedVnd: collectedVnd.toString(),
        }),
      ],
    );
  }
}
