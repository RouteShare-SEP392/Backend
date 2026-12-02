import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  WalletBankAccount,
  WalletBankAccountReview,
} from '../../dto/wallet-bank-account.dto';

const SUMMARY =
  'id, driver_id AS "driverId", bank_bin AS "bankBin", account_holder AS "accountHolder", right(account_number, 4) AS "lastFour", status';

@Injectable()
export class WalletBankAccountService {
  constructor(private readonly db: DataSource) {}

  async submit(
    driverId: string,
    bankBin: string,
    accountNumber: string,
    accountHolder: string,
  ): Promise<WalletBankAccount> {
    const holder = accountHolder.trim();
    if (
      !/^\d{6}$/.test(bankBin) ||
      !/^\d{5,32}$/.test(accountNumber) ||
      holder.length < 2 ||
      holder.length > 150 ||
      /[\u0000-\u001f\u007f]/.test(holder)
    ) {
      throw new BadRequestException(
        'Thông tin tài khoản ngân hàng không hợp lệ.',
      );
    }
    const args = [driverId, bankBin, accountNumber, holder];
    const [account] = (await this.db.query(
      `INSERT INTO driver_wallet_bank_accounts (driver_id, bank_bin, account_number, account_holder)
       SELECT driver_id, $2, $3, $4 FROM driver_wallets WHERE driver_id = $1
       ON CONFLICT (driver_id, bank_bin, account_number)
       WHERE status IN ('PENDING', 'APPROVED') DO NOTHING
       RETURNING ${SUMMARY}`,
      args,
    )) as WalletBankAccount[];
    if (account) return account;
    const [existing] = (await this.db.query(
      `SELECT ${SUMMARY} FROM driver_wallet_bank_accounts
       WHERE driver_id = $1 AND bank_bin = $2 AND account_number = $3
         AND status IN ('PENDING', 'APPROVED')`,
      args.slice(0, 3),
    )) as WalletBankAccount[];
    if (!existing)
      throw new NotFoundException(
        'Không tìm thấy ví hoặc tài khoản đã đổi trạng thái.',
      );
    if (existing.accountHolder !== holder)
      throw new ConflictException('Tài khoản đã đăng ký với tên khác.');
    return existing;
  }

  list(driverId: string): Promise<WalletBankAccount[]> {
    return this.db.query(
      `SELECT ${SUMMARY} FROM driver_wallet_bank_accounts
       WHERE driver_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
      [driverId],
    );
  }

  pending(page: number): Promise<WalletBankAccount[]> {
    if (!Number.isInteger(page) || page < 1 || page > 10000) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    return this.db.query(
      `SELECT ${SUMMARY} FROM driver_wallet_bank_accounts
       WHERE status = 'PENDING' ORDER BY created_at, id LIMIT 30 OFFSET $1`,
      [(page - 1) * 30],
    );
  }

  async reviewDetails(id: string): Promise<WalletBankAccountReview> {
    const [row] = (await this.db.query(
      `SELECT ${SUMMARY}, account_number AS "accountNumber"
       FROM driver_wallet_bank_accounts WHERE id = $1 AND status = 'PENDING'`,
      [id],
    )) as (WalletBankAccount & { accountNumber: string })[];
    if (!row)
      throw new NotFoundException(
        'Không tìm thấy tài khoản đang chờ xác minh.',
      );
    const { accountNumber, ...account } = row;
    return { accountNumber, account };
  }

  async review(
    adminId: string,
    id: string,
    approve: boolean,
  ): Promise<WalletBankAccount> {
    const [account] = (await this.db.query(
      `WITH reviewed AS (
         UPDATE driver_wallet_bank_accounts
         SET status = $3, reviewed_by = $2, reviewed_at = clock_timestamp()
         WHERE id = $1 AND status = 'PENDING' AND driver_id <> $2
         RETURNING ${SUMMARY}
       ) SELECT * FROM reviewed`,
      [id, adminId, approve ? 'APPROVED' : 'REJECTED'],
    )) as WalletBankAccount[];
    if (!account)
      throw new ConflictException(
        'Không thể duyệt tài khoản này hoặc tài khoản đã được xử lý.',
      );
    return account;
  }
}
