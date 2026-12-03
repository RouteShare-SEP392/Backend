import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';

interface PayoutRequest {
  referenceId: string;
  amount: number;
  description: string;
  toBin: string;
  toAccountNumber: string;
}

interface PayoutResult {
  id: string;
  referenceId: string;
  approvalState: string;
  transactions: unknown[];
}

interface SourceBalanceEnvelope {
  code?: string;
  data?: { currency?: string; balance?: string };
}

@Injectable()
export class PayosPayoutClient {
  private readonly logger = new Logger(PayosPayoutClient.name);

  constructor(private readonly config: ConfigService) {}

  async submit(
    input: PayoutRequest,
    idempotencyKey: string,
  ): Promise<PayoutResult> {
    const checksum = this.config
      .get<string>('PAYOS_PAYOUT_CHECKSUM_KEY')
      ?.trim();
    if (!checksum || !idempotencyKey.trim()) {
      throw new ServiceUnavailableException(
        'Kênh chi payOS chưa được cấu hình.',
      );
    }
    const signatureMessage = Object.entries(input)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(
        ([key, value]) =>
          `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`,
      )
      .join('&');
    const result = await this.getData('/v1/payouts', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-idempotency-key': idempotencyKey,
        'x-signature': createHmac('sha256', checksum)
          .update(signatureMessage)
          .digest('hex'),
      },
      body: JSON.stringify(input),
    });
    const payout = this.parsePayout(result);
    if (payout.referenceId !== input.referenceId) {
      this.logger.warn('payOS payout submit returned a different reference.');
      throw new ServiceUnavailableException(
        'Chưa thể xác minh lệnh chi payOS.',
      );
    }
    return payout;
  }

  async findByReference(referenceId: string): Promise<PayoutResult[]> {
    const search = new URLSearchParams({ referenceId, limit: '2' });
    const list = (await this.getData(`/v1/payouts?${search}`)) as {
      payouts?: unknown;
    } | null;
    if (!Array.isArray(list?.payouts)) {
      this.logger.warn('payOS payout lookup returned an invalid payout list.');
      throw new ServiceUnavailableException(
        'Chưa thể xác minh lệnh chi payOS.',
      );
    }
    return list.payouts
      .map((row) => this.parsePayout(row))
      .filter((row) => row.referenceId === referenceId);
  }

  async getById(payoutId: string): Promise<PayoutResult> {
    const result = this.parsePayout(
      await this.getData(`/v1/payouts/${encodeURIComponent(payoutId)}`),
    );
    if (result.id !== payoutId) {
      throw new ServiceUnavailableException(
        'Chưa thể xác minh lệnh chi payOS.',
      );
    }
    return result;
  }

  private parsePayout(data: unknown): PayoutResult {
    const payout = data as Partial<PayoutResult> | null;
    if (
      !payout ||
      typeof payout.id !== 'string' ||
      !payout.id ||
      typeof payout.referenceId !== 'string' ||
      !payout.referenceId ||
      typeof payout.approvalState !== 'string' ||
      !Array.isArray(payout.transactions)
    ) {
      throw new ServiceUnavailableException(
        'Chưa thể xác minh lệnh chi payOS.',
      );
    }
    return {
      id: payout.id,
      referenceId: payout.referenceId,
      approvalState: payout.approvalState,
      transactions: payout.transactions,
    };
  }

  private async getData(path: string, options?: RequestInit): Promise<unknown> {
    const operation =
      options?.method === 'POST'
        ? 'submit'
        : path.startsWith('/v1/payouts?')
          ? 'lookup'
          : 'read';
    const clientId = this.config.get<string>('PAYOS_PAYOUT_CLIENT_ID')?.trim();
    const apiKey = this.config.get<string>('PAYOS_PAYOUT_API_KEY')?.trim();
    if (!clientId || !apiKey) {
      throw new ServiceUnavailableException(
        'Kênh chi payOS chưa được cấu hình.',
      );
    }
    try {
      const response = await fetch(`https://api-merchant.payos.vn${path}`, {
        ...options,
        headers: {
          'x-client-id': clientId,
          'x-api-key': apiKey,
          ...options?.headers,
        },
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });
      const envelope = (await response.json().catch(() => null)) as {
        code?: unknown;
        data?: unknown;
      } | null;
      if (response.ok && envelope?.code === '00') return envelope.data;
      const code =
        typeof envelope?.code === 'string' &&
        /^[A-Za-z0-9_-]{1,24}$/.test(envelope.code)
          ? envelope.code
          : 'unknown';
      this.logger.warn(
        `payOS payout ${operation} rejected (HTTP ${response.status}, code ${code}).`,
      );
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'TimeoutError'
          ? 'timeout'
          : 'transport error';
      this.logger.warn(`payOS payout ${operation} failed (${reason}).`);
    }
    throw new ServiceUnavailableException('Chưa thể xác minh lệnh chi payOS.');
  }

  async getSourceBalanceVnd(): Promise<string> {
    const clientId = this.config.get<string>('PAYOS_PAYOUT_CLIENT_ID');
    const apiKey = this.config.get<string>('PAYOS_PAYOUT_API_KEY');
    if (!clientId?.trim() || !apiKey?.trim()) {
      throw new ServiceUnavailableException(
        'Kênh chi payOS chưa được cấu hình.',
      );
    }

    try {
      const response = await fetch(
        'https://api-merchant.payos.vn/v1/payouts-account/balance',
        {
          headers: { 'x-client-id': clientId, 'x-api-key': apiKey },
          signal: AbortSignal.timeout(5000),
          redirect: 'error',
        },
      );
      if (response.ok) {
        const result = (await response.json()) as SourceBalanceEnvelope | null;
        const balance = result?.data?.balance;
        if (
          result?.code === '00' &&
          result.data?.currency === 'VND' &&
          typeof balance === 'string' &&
          /^\d+(?:\.\d+)?$/.test(balance)
        ) {
          return balance;
        }
      }
    } catch {
      // Keep provider responses and transport errors out of the client-facing error.
    }
    throw new ServiceUnavailableException('Chưa thể kiểm tra số dư nguồn chi.');
  }
}
