import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { PayosCollectionClient } from './payos-collection-client.service';

const config = new ConfigService({
  PAYOS_COLLECTION_CLIENT_ID: 'collection-id',
  PAYOS_COLLECTION_API_KEY: 'collection-key',
  PAYOS_COLLECTION_CHECKSUM_KEY: 'test-secret',
  PAYOS_COLLECTION_RETURN_URL: 'https://example.com/return',
  PAYOS_COLLECTION_CANCEL_URL: 'https://example.com/cancel',
});

const sign = (message: string) =>
  createHmac('sha256', 'test-secret').update(message).digest('hex');

afterEach(() => jest.restoreAllMocks());

it('requires signed transaction details bound to the original link for reconciliation', async () => {
  const data = {
    id: 'link',
    orderCode: 123,
    amount: 50000,
    amountPaid: 50000,
    status: 'PAID',
    transactions: [
      { reference: 'bank-ref', accountNumber: '0123', amount: 50000 },
    ],
  };
  const signature = sign(
    'amount=50000&amountPaid=50000&id=link&orderCode=123&status=PAID&transactions=[{"accountNumber":"0123","amount":50000,"reference":"bank-ref"}]',
  );
  const reply = () =>
    new Response(JSON.stringify({ code: '00', data, signature }));
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => reply());
  const client = new PayosCollectionClient(config);
  await expect(client.lookup(123, 'link', 50000)).resolves.toMatchObject({
    transfers: [
      { accountNumber: '0123', reference: 'bank-ref', amount: 50000 },
    ],
  });
  await expect(client.lookup(123, 'another-link', 50000)).rejects.toThrow();
  data.transactions[0].reference = 'changed';
  await expect(client.lookup(123, 'link', 50000)).rejects.toThrow();
});

it.each([
  ['MB01 2345 6789', 'MB0123456789'],
  ['00 123 456 789', '00123456789'],
])(
  'signs checkout requests and preserves the account identifier %s',
  async (rawAccount, accountNumber) => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          code: '00',
          data: {
            orderCode: 123,
            amount: 50000,
            currency: 'VND',
            status: 'PENDING',
            paymentLinkId: 'link-1',
            accountNumber: rawAccount,
            bin: '970422',
            qrCode: 'qr',
            checkoutUrl: 'https://pay.payos.vn/web/link-1',
          },
        }),
      ),
    );
    await expect(
      new PayosCollectionClient(config).create(123, 50000, 'NAPVI'),
    ).resolves.toMatchObject({
      paymentLinkId: 'link-1',
      accountNumber,
    });
    const request = fetch.mock.calls[0][1];
    expect(JSON.parse(String(request?.body)).signature).toBe(
      sign(
        'amount=50000&cancelUrl=https://example.com/cancel&description=NAPVI&orderCode=123&returnUrl=https://example.com/return',
      ),
    );
  },
);

it('accepts a verified transfer and rejects a modified amount', () => {
  const client = new PayosCollectionClient(config);
  const data = {
    reference: 'bank-1',
    paymentLinkId: 'link-1',
    orderCode: 123,
    amount: 50000,
    accountNumber: '0123456789',
    currency: 'VND',
    code: '00',
  };
  const body = {
    data,
    signature: sign(
      'accountNumber=0123456789&amount=50000&code=00&currency=VND&orderCode=123&paymentLinkId=link-1&reference=bank-1',
    ),
  };
  expect(client.verifyWebhook(body)).toMatchObject({
    reference: 'bank-1',
    amount: 50000,
  });
  expect(() =>
    client.verifyWebhook({ ...body, data: { ...data, amount: 1 } }),
  ).toThrow();
});
