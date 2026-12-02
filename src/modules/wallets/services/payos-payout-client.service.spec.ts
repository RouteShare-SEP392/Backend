import { ConfigService } from '@nestjs/config';
import { PayosPayoutClient } from './payos-payout-client.service';

describe('PayosPayoutClient source balance', () => {
  afterEach(() => jest.restoreAllMocks());

  it('reads source balance using payout channel credentials and preserves decimal precision', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          code: '00',
          data: { currency: 'VND', balance: '9007199254740993.00' },
        }),
      ),
    );
    const client = new PayosPayoutClient(
      new ConfigService({
        PAYOS_PAYOUT_CLIENT_ID: 'payout-client',
        PAYOS_PAYOUT_API_KEY: 'payout-key',
        PAYOS_COLLECTION_API_KEY: 'collection-key',
      }),
    );
    await expect(client.getSourceBalanceVnd()).resolves.toBe(
      '9007199254740993.00',
    );
    expect(fetch).toHaveBeenCalledWith(
      'https://api-merchant.payos.vn/v1/payouts-account/balance',
      expect.objectContaining({
        headers: { 'x-client-id': 'payout-client', 'x-api-key': 'payout-key' },
      }),
    );
  });

  it('skips the network if the payout channel is unconfigured', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    await expect(
      new PayosPayoutClient(new ConfigService({})).getSourceBalanceVnd(),
    ).rejects.toThrow('Kênh chi payOS chưa được cấu hình.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects an unsuccessful provider envelope without exposing provider details', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          code: '99',
          desc: 'provider internal detail',
          data: { currency: 'VND', balance: '50000' },
        }),
      ),
    );
    const client = new PayosPayoutClient(
      new ConfigService({
        PAYOS_PAYOUT_CLIENT_ID: 'payout-client',
        PAYOS_PAYOUT_API_KEY: 'payout-key',
      }),
    );
    await expect(client.getSourceBalanceVnd()).rejects.toThrow(
      'Chưa thể kiểm tra số dư nguồn chi.',
    );
  });
});
