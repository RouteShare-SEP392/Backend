import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { WalletTopup } from '../../dto/wallet-topup.dto';
import { PayosCollectionClient } from '../payos/payos-collection-client.service';

interface TopupRow {
  id: string;
  order_code: string;
  amount_vnd: string;
  credited_at: Date | null;
  qr_code: string | null;
  checkout_url: string | null;
  payment_link_id: string | null;
  created_at: Date;
  provider_status?: string;
}

const COLUMNS =
  'id, order_code, amount_vnd, credited_at, qr_code, checkout_url, payment_link_id, created_at, provider_status';

@Injectable()
export class WalletTopupRequestService {
  constructor(
    private readonly db: DataSource,
    private readonly payos: PayosCollectionClient,
    private readonly config: ConfigService,
  ) {}

  async request(
    driverId: string,
    requestId: string,
    amountVnd: string,
  ): Promise<WalletTopup> {
    if (!/^[1-9]\d{0,11}$/.test(amountVnd)) {
      throw new BadRequestException('Số tiền nạp phải là số nguyên dương.');
    }

    const [existing] = (await this.db.query(
      `SELECT ${COLUMNS} FROM driver_wallet_topups
       WHERE driver_id = $1 AND client_request_id = $2`,
      [driverId, requestId],
    )) as TopupRow[];
    if (existing) return this.replay(existing, amountVnd);
    if (this.config.get<string>('WALLET_TOPUP_ENABLED') !== 'true') {
      throw new ServiceUnavailableException('Chưa mở nạp tiền vào ví.');
    }

    const [reserved] = (await this.db.query(
      `INSERT INTO driver_wallet_topups (driver_id, client_request_id, amount_vnd)
       SELECT driver_id, $2, $3 FROM driver_wallets WHERE driver_id = $1
       ON CONFLICT (driver_id, client_request_id) DO NOTHING RETURNING ${COLUMNS}`,
      [driverId, requestId, amountVnd],
    )) as TopupRow[];
    if (!reserved) {
      const [raced] = (await this.db.query(
        `SELECT ${COLUMNS} FROM driver_wallet_topups
         WHERE driver_id = $1 AND client_request_id = $2`,
        [driverId, requestId],
      )) as TopupRow[];
      if (!raced) throw new NotFoundException('Không tìm thấy ví.');
      return this.replay(raced, amountVnd);
    }

    const link = await this.payos.create(
      Number(reserved.order_code),
      Number(amountVnd),
      'NAPVI',
    );
    const [linked] = (await this.db.query(
      `WITH saved AS (
         UPDATE driver_wallet_topups
         SET payment_link_id = $2, account_number = $3, qr_code = $4, checkout_url = $5
         WHERE id = $1 AND payment_link_id IS NULL RETURNING ${COLUMNS}
       ) SELECT * FROM saved`,
      [
        reserved.id,
        link.paymentLinkId,
        link.accountNumber,
        link.qrCode,
        link.checkoutUrl,
      ],
    )) as TopupRow[];
    if (!linked)
      throw new ServiceUnavailableException(
        'Yêu cầu nạp tiền đang được đối soát.',
      );
    return this.view(linked);
  }

  async status(driverId: string, id: string): Promise<WalletTopup> {
    const [row] = await this.db.query(
      `SELECT ${COLUMNS} FROM driver_wallet_topups WHERE driver_id = $1 AND id = $2`,
      [driverId, id],
    );
    if (!row) throw new NotFoundException('Không tìm thấy yêu cầu nạp tiền.');
    return this.view(row);
  }

  async requestCheck(driverId: string, id: string): Promise<boolean> {
    const [scheduled] = await this.db.query(
      `WITH due AS (
        UPDATE driver_wallet_topups SET manual_check_at = now(), next_check_at = now()
        WHERE id = $1 AND driver_id = $2 AND credited_at IS NULL AND next_check_at IS NOT NULL
          AND created_at <= now() - interval '10 seconds'
          AND (manual_check_at IS NULL OR manual_check_at <= now() - interval '30 seconds')
        RETURNING id
      ) SELECT id FROM due`,
      [id, driverId],
    );
    return Boolean(scheduled);
  }

  private replay(row: TopupRow, amountVnd: string): WalletTopup {
    if (row.amount_vnd !== amountVnd) {
      throw new ConflictException(
        'Mã yêu cầu đã được sử dụng với số tiền khác.',
      );
    }
    return this.view(row);
  }

  private view(row: TopupRow): WalletTopup {
    let state: WalletTopup['state'] = 'CREATING';
    if (row.credited_at) state = 'CREDITED';
    else if (
      ['CLOSED', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(
        row.provider_status ?? '',
      )
    )
      state = 'CLOSED';
    else if (row.provider_status === 'RECONCILIATION') state = 'RECONCILIATION';
    else if (row.checkout_url) state = 'PENDING_PAYMENT';
    else if (row.payment_link_id) state = 'RECONCILIATION';
    else if (row.created_at && Date.now() - row.created_at.getTime() > 30_000)
      state = 'CHECKOUT_UNAVAILABLE';
    return {
      id: row.id,
      amountVnd: row.amount_vnd,
      state,
      qrCode: state === 'PENDING_PAYMENT' ? row.qr_code : null,
      checkoutUrl: state === 'PENDING_PAYMENT' ? row.checkout_url : null,
    };
  }
}
