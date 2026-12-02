import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface SourceBalanceEnvelope {
  code?: string;
  data?: { currency?: string; balance?: string };
}

@Injectable()
export class PayosPayoutClient {
  constructor(private readonly config: ConfigService) {}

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
