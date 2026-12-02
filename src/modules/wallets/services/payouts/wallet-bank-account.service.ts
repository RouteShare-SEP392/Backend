import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WalletBankAccount } from '../../dto/wallet-bank-account.dto';

import { RECEIVING_BANKS } from '../../../bookings/services/direct-bank-transfer.service';
import { CassoAccountLookupService } from './casso-account-lookup.service';

const SUMMARY = `id, driver_id AS "driverId", bank_bin AS "bankBin", account_holder AS "accountHolder", right(account_number, 4) AS "lastFour", CASE WHEN verified_at IS NOT NULL THEN status ELSE 'PENDING' END AS status`;

@Injectable()
export class WalletBankAccountService {
  constructor(
    private readonly db: DataSource,
    private readonly lookup: CassoAccountLookupService,
  ) {}

  async preview(driverId: string, bankBin: string, accountNumber: string) {
    if (
      !RECEIVING_BANKS.some(({ bin }) => bin === bankBin) ||
      !/^\d{5,32}$/.test(accountNumber)
    ) {
      throw new BadRequestException(
        'Thông tin tài khoản ngân hàng không hợp lệ.',
      );
    }
    const [wallet] = await this.db.query(
      'SELECT driver_id FROM driver_wallets WHERE driver_id = $1',
      [driverId],
    );
    if (!wallet) throw new NotFoundException('Không tìm thấy ví.');
    return this.lookup.name(bankBin, accountNumber);
  }

  async submit(
    driverId: string,
    bankBin: string,
    accountNumber: string,
    accountHolder: string,
  ): Promise<WalletBankAccount> {
    const holder = await this.preview(driverId, bankBin, accountNumber);
    if (holder !== accountHolder) {
      throw new ConflictException(
        'Tên người thụ hưởng đã thay đổi. Vui lòng kiểm tra lại.',
      );
    }
    const [account] = await this.db.query(
      `INSERT INTO driver_wallet_bank_accounts
         (driver_id, bank_bin, account_number, account_holder, status, verified_at)
       SELECT driver_id, $2, $3, $4, 'APPROVED', clock_timestamp()
       FROM driver_wallets WHERE driver_id = $1
       ON CONFLICT (driver_id, bank_bin, account_number)
         WHERE status IN ('PENDING', 'APPROVED')
       DO UPDATE SET account_holder = EXCLUDED.account_holder, status = 'APPROVED',
         verified_at = EXCLUDED.verified_at, reviewed_by = NULL, reviewed_at = NULL
       WHERE driver_wallet_bank_accounts.verified_at IS NULL
       RETURNING ${SUMMARY}`,
      [driverId, bankBin, accountNumber, holder],
    );
    if (account) return account;
    const [existing] = await this.db.query(
      `SELECT ${SUMMARY} FROM driver_wallet_bank_accounts
       WHERE driver_id = $1 AND bank_bin = $2 AND account_number = $3 AND verified_at IS NOT NULL`,
      [driverId, bankBin, accountNumber],
    );
    if (existing?.accountHolder === holder) return existing;
    throw new ConflictException('Chưa thể lưu tài khoản đã xác minh.');
  }
  list(driverId: string): Promise<WalletBankAccount[]> {
    return this.db.query(
      `SELECT ${SUMMARY} FROM driver_wallet_bank_accounts
       WHERE driver_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
      [driverId],
    );
  }
}
