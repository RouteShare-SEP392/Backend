import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SettingsService } from '../../../settings/services/settings.service';
import { WalletLedgerService } from '../accounts/wallet-ledger.service';

interface WithdrawalRow {
  id: string;
  amount_vnd: string;
  bank_account_id: string;
  status: string;
}

@Injectable()
export class WalletWithdrawalRequestService {
  constructor(
    private readonly db: DataSource,
    private readonly settings: SettingsService,
    private readonly ledger: WalletLedgerService,
  ) {}

  async list(driverId: string) {
    return this.db.query(
      `SELECT id, amount_vnd::text AS "amountVnd", status FROM driver_wallet_withdrawals
        WHERE driver_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20`,
      [driverId],
    );
  }

  async reserve(
    driverId: string,
    requestId: string,
    bankAccountId: string,
    amountVnd: string,
    acceptingNewRequests = true,
  ) {
    if (!/^[1-9]\d{0,11}$/.test(amountVnd)) {
      throw new BadRequestException('Số tiền rút phải là số nguyên dương.');
    }
    return this.db.transaction(async (manager) => {
      const [wallet] = await manager.query(
        'SELECT available_vnd FROM driver_wallets WHERE driver_id = $1 FOR UPDATE',
        [driverId],
      );
      if (!wallet) throw new NotFoundException('Không tìm thấy ví.');
      const [existing]: WithdrawalRow[] = await manager.query(
        `SELECT id, amount_vnd, bank_account_id, status FROM driver_wallet_withdrawals
         WHERE driver_id = $1 AND client_request_id = $2`,
        [driverId, requestId],
      );
      if (existing) {
        if (
          existing.amount_vnd !== amountVnd ||
          existing.bank_account_id !== bankAccountId
        ) {
          throw new ConflictException(
            'Mã yêu cầu rút đã được dùng với thông tin khác.',
          );
        }
        return { id: existing.id, amountVnd, status: existing.status };
      }
      if (!acceptingNewRequests) {
        throw new ServiceUnavailableException('Tính năng rút tiền chưa mở.');
      }
      const amount = BigInt(amountVnd);
      const available = BigInt(wallet.available_vnd);
      if (amount > available) {
        throw new BadRequestException('Số dư khả dụng không đủ.');
      }
      const settings = await this.settings.getAppSettings(manager);
      if (amount < BigInt(settings.walletMinWithdrawalVnd) && amount !== available) {
        throw new BadRequestException('Số tiền rút nhỏ hơn mức tối thiểu.');
      }
      const [withdrawal]: WithdrawalRow[] = await manager.query(
        `INSERT INTO driver_wallet_withdrawals
           (driver_id, client_request_id, bank_account_id, bank_bin, account_number, account_holder, amount_vnd, submission_started)
         SELECT driver_id, $2, id, bank_bin, account_number, account_holder, $4, false
         FROM driver_wallet_bank_accounts
         WHERE driver_id = $1 AND id = $3 AND status = 'APPROVED' AND verified_at IS NOT NULL
         RETURNING id, amount_vnd, bank_account_id, status`,
        [driverId, requestId, bankAccountId, amountVnd],
      );
      if (!withdrawal)
        throw new NotFoundException(
          'Không tìm thấy tài khoản nhận đã xác minh.',
        );
      const operationId = `withdrawal-hold:${withdrawal.id}`;
      await this.ledger.apply(manager, driverId, {
        operationId,
        availableDeltaVnd: -amount,
        heldDeltaVnd: amount,
      });
      // Durable QUEUED state is the submission source for the payout worker.
      return { id: withdrawal.id, amountVnd, status: withdrawal.status };
    });
  }
}
