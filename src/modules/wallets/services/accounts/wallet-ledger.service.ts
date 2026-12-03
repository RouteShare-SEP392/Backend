import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';

interface WalletOperation {
  operationId: string;
  availableDeltaVnd: bigint;
  heldDeltaVnd: bigint;
  bookingId?: string;
  topupId?: string;
}

@Injectable()
export class WalletLedgerService {
  async apply(
    manager: EntityManager,
    driverId: string,
    operation: WalletOperation,
  ) {
    if (!manager.queryRunner?.isTransactionActive) {
      throw new Error('Wallet movements require an active transaction');
    }

    const [wallet] = await manager.query(
      'SELECT available_vnd, held_vnd FROM driver_wallets WHERE driver_id = $1 FOR UPDATE',
      [driverId],
    );
    if (!wallet) throw new NotFoundException('Không tìm thấy ví.');

    const { operationId, availableDeltaVnd, heldDeltaVnd } = operation;
    const availableVnd = BigInt(wallet.available_vnd);
    const heldVnd = BigInt(wallet.held_vnd);
    const [previous] = await manager.query(
      `SELECT available_delta_vnd, held_delta_vnd, booking_id, topup_id FROM driver_wallet_journal
       WHERE driver_id = $1 AND operation_id = $2`,
      [driverId, operationId],
    );
    if (previous) {
      if (
        BigInt(previous.available_delta_vnd) !== availableDeltaVnd ||
        BigInt(previous.held_delta_vnd) !== heldDeltaVnd ||
        (previous.booking_id ?? null) !== (operation.bookingId ?? null) ||
        (previous.topup_id ?? null) !== (operation.topupId ?? null)
      ) {
        throw new ConflictException(
          'Mã giao dịch ví đã được dùng với số tiền khác.',
        );
      }
      return { availableVnd, heldVnd };
    }

    const nextAvailable = availableVnd + availableDeltaVnd;
    const nextHeld = heldVnd + heldDeltaVnd;
    if (nextAvailable < 0n || nextHeld < 0n) {
      throw new ConflictException('Số dư ví không đủ.');
    }
    await manager.query(
      `INSERT INTO driver_wallet_journal
         (driver_id, operation_id, available_delta_vnd, held_delta_vnd, booking_id, topup_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        driverId,
        operationId,
        availableDeltaVnd.toString(),
        heldDeltaVnd.toString(),
        operation.bookingId ?? null,
        operation.topupId ?? null,
      ],
    );
    await manager.query(
      'UPDATE driver_wallets SET available_vnd = $2, held_vnd = $3 WHERE driver_id = $1',
      [driverId, nextAvailable.toString(), nextHeld.toString()],
    );
    return { availableVnd: nextAvailable, heldVnd: nextHeld };
  }
}
