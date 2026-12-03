import { ConfigService } from '@nestjs/config';
import { CassoAccountLookupService } from './casso-account-lookup.service';

afterEach(() => jest.restoreAllMocks());

it('distinguishes a Casso plan restriction from an unverified beneficiary', async () => {
  const fetch = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ access_token: 'token' })),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'plan_required' }), { status: 403 }),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ code: '42', data: null })),
    );
  const service = new CassoAccountLookupService(
    new ConfigService({
      CASSO_APP_ID: ' app ',
      CASSO_APP_SECRET: ' secret ',
    }),
  );

  await expect(service.name('970415', '0123456789')).rejects.toThrow(
    'Dịch vụ tra cứu tài khoản chưa khả dụng.',
  );
  await expect(service.name('970415', '0123456789')).rejects.toThrow(
    'Chưa xác minh được người thụ hưởng.',
  );
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
    app_id: 'app',
    app_secret: 'secret',
  });
});
