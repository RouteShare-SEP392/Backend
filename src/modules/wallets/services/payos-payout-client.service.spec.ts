import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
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

describe('PayosPayoutClient single payout', () => {
  afterEach(() => jest.restoreAllMocks());
  const client = new PayosPayoutClient(
    new ConfigService({
      PAYOS_PAYOUT_CLIENT_ID: 'payout-client',
      PAYOS_PAYOUT_API_KEY: 'payout-key',
      PAYOS_PAYOUT_CHECKSUM_KEY: 'payout-checksum',
    }),
  );

  it('looks up the original reference and keeps an empty result unresolved', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ code: '00', data: { payouts: [] } })),
    );
    await expect(client.findByReference('withdrawal-1')).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledWith(
      'https://api-merchant.payos.vn/v1/payouts?referenceId=withdrawal-1&limit=2',
      expect.any(Object),
    );
  });

  it('reuses the supplied stable key and signs the URI-encoded payload', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          code: '00',
          data: {
            id: 'payout-1',
            referenceId: 'withdrawal-1',
            approvalState: 'PROCESSING',
            transactions: [],
          },
        }),
      ),
    );
    const input = {
      referenceId: 'withdrawal-1',
      amount: 50000,
      description: 'RUT TIEN',
      toBin: '970422',
      toAccountNumber: '0123456789',
    };
    await expect(client.submit(input, 'stable-key')).resolves.toMatchObject({
      id: 'payout-1',
      approvalState: 'PROCESSING',
    });
    const headers = fetch.mock.calls[0][1]?.headers;
    expect(headers).toMatchObject({
      'x-idempotency-key': 'stable-key',
      'x-signature': createHmac('sha256', 'payout-checksum')
        .update(
          'amount=50000&description=RUT%20TIEN&referenceId=withdrawal-1&toAccountNumber=0123456789&toBin=970422',
        )
        .digest('hex'),
    });
  });
});
