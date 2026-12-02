import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class CassoAccountLookupService {
  private token?: { value: string; expiresAt: number };
  private fetching?: Promise<string>;

  constructor(private readonly config: ConfigService) {}

  async name(bankBin: string, accountNumber: string): Promise<string> {
    let result: { code?: string; data?: { accountName?: unknown } };
    try {
      const token = await this.accessToken();
      const response = await fetch(
        'https://openapi.casso.vn/paykit/v1/lookup',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ bin: Number(bankBin), accountNumber }),
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        },
      );
      if (response.status === 401 && this.token?.value === token)
        this.token = undefined;
      if (!response.ok) throw new Error();
      result = await response.json();
    } catch {
      throw new ServiceUnavailableException(
        'Chưa thể tra cứu tài khoản. Vui lòng thử lại.',
      );
    }
    const name =
      typeof result?.data?.accountName === 'string'
        ? result.data.accountName.trim()
        : '';
    if (
      result?.code !== '00' ||
      name.length < 2 ||
      name.length > 150 ||
      /\p{Cc}/u.test(name)
    ) {
      throw new BadRequestException('Chưa xác minh được người thụ hưởng.');
    }
    return name;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now())
      return this.token.value;
    this.fetching ??= this.fetchToken().finally(() => {
      this.fetching = undefined;
    });
    return this.fetching;
  }

  private async fetchToken(): Promise<string> {
    const app_id = this.config.get<string>('CASSO_APP_ID');
    const app_secret = this.config.get<string>('CASSO_APP_SECRET');
    if (!app_id || !app_secret) throw new Error();
    const response = await fetch('https://openapi.casso.vn/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id, app_secret }),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (typeof data?.access_token !== 'string' || !data.access_token)
      throw new Error();
    this.token = { value: data.access_token, expiresAt: Date.now() + 60000 };
    return this.token.value;
  }
}
