import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';

function normalizeAccountNumber(value: unknown): string {
  // VietQR Pro can return alphanumeric virtual account identifiers.
  const account = typeof value === 'string' ? value.replace(/\s+/g, '') : '';
  return /^[a-z0-9]{1,32}$/i.test(account) ? account : '';
}

interface CollectionLink {
  orderCode: number;
  amount: number;
  currency: string;
  paymentLinkId: string;
  accountNumber: string;
  bin: string;
  qrCode: string;
  checkoutUrl: string;
}

export interface CollectionWebhook {
  orderCode: number;
  amount: number;
  currency: string;
  paymentLinkId: string;
  accountNumber: string;
  virtualAccountNumber?: string;
  reference: string;
  code: string;
}

@Injectable()
export class PayosCollectionClient {
  private readonly logger = new Logger(PayosCollectionClient.name);
  constructor(private readonly config: ConfigService) {}

  async create(
    orderCode: number,
    amount: number,
    description: string,
  ): Promise<CollectionLink> {
    if (
      !Number.isSafeInteger(orderCode) ||
      orderCode <= 0 ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      !/^[A-Z0-9 ]{1,9}$/.test(description)
    ) {
      throw new BadRequestException('Thông tin yêu cầu nạp tiền không hợp lệ.');
    }
    const clientId = this.required('PAYOS_COLLECTION_CLIENT_ID');
    const apiKey = this.required('PAYOS_COLLECTION_API_KEY');
    const returnUrl = this.required('PAYOS_COLLECTION_RETURN_URL');
    const cancelUrl = this.required('PAYOS_COLLECTION_CANCEL_URL');
    const checksumKey = this.required('PAYOS_COLLECTION_CHECKSUM_KEY');
    const data = { amount, cancelUrl, description, orderCode, returnUrl };

    try {
      const response = await fetch(
        'https://api-merchant.payos.vn/v2/payment-requests',
        {
          method: 'POST',
          headers: {
            'x-client-id': clientId,
            'x-api-key': apiKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            ...data,
            signature: this.signature(data, checksumKey).toString('hex'),
          }),
          signal: AbortSignal.timeout(5000),
          redirect: 'error',
        },
      );
      if (response.ok) {
        const result = (await response.json()) as {
          code?: string;
          data?: CollectionLink;
        } | null;
        const link = result?.data;
        if (result?.code === '00') {
          const invalid = this.invalidCheckoutFields(link, orderCode, amount);
          if (link && invalid.length === 0) {
            return {
              ...link,
              accountNumber: normalizeAccountNumber(link.accountNumber),
            };
          }
          this.logger.warn(
            `payOS created order ${orderCode}, but checkout validation rejected: ${invalid.join(', ')}.` +
              (invalid.includes('accountNumber')
                ? ` accountNumber format: ${typeof link?.accountNumber === 'string' ? (link.accountNumber.trim() ? 'non-digit characters' : 'empty string') : typeof link?.accountNumber}.`
                : ''),
          );
          throw new ServiceUnavailableException('Chưa thể tạo mã nạp tiền.');
        }
        const code =
          typeof result?.code === 'string' && /^\d{2,4}$/.test(result.code)
            ? result.code
            : 'unknown';
        this.logger.warn(
          `payOS checkout unavailable for order ${orderCode} (code ${code}).`,
        );
      } else {
        this.logger.warn(
          `payOS checkout HTTP ${response.status} for order ${orderCode}.`,
        );
      }
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.warn(`payOS checkout request failed for order ${orderCode}.`);
    }
    throw new ServiceUnavailableException('Chưa thể tạo mã nạp tiền.');
  }

  private invalidCheckoutFields(
    link: CollectionLink | undefined,
    orderCode: number,
    amount: number,
  ) {
    if (!link) return ['data'];
    const invalid: string[] = [];
    if (link.orderCode !== orderCode) invalid.push('orderCode');
    if (link.amount !== amount) invalid.push('amount');
    if (link.currency !== 'VND') invalid.push('currency');
    if (typeof link.paymentLinkId !== 'string' || !link.paymentLinkId)
      invalid.push('paymentLinkId');
    if (!normalizeAccountNumber(link.accountNumber))
      invalid.push('accountNumber');
    if (typeof link.bin !== 'string' || !/^\d{6}$/.test(link.bin))
      invalid.push('bin');
    if (typeof link.qrCode !== 'string' || !link.qrCode) invalid.push('qrCode');
    try {
      if (
        typeof link.checkoutUrl !== 'string' ||
        new URL(link.checkoutUrl).origin !== 'https://pay.payos.vn'
      )
        invalid.push('checkoutUrl');
    } catch {
      invalid.push('checkoutUrl');
    }
    return invalid;
  }

  async lookup(orderCode: number, linkId: string | null, amount: number) {
    const response = await fetch(
      `https://api-merchant.payos.vn/v2/payment-requests/${orderCode}`,
      {
        headers: {
          'x-client-id': this.required('PAYOS_COLLECTION_CLIENT_ID'),
          'x-api-key': this.required('PAYOS_COLLECTION_API_KEY'),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      },
    );
    const unavailable = () =>
      new ServiceUnavailableException('Chưa thể đối soát giao dịch nạp ví.');
    if (!response.ok) throw unavailable();
    const result = await response.json();
    const data = result?.data;
    if (
      result?.code !== '00' ||
      typeof data?.id !== 'string' ||
      !data.id ||
      (linkId !== null && data.id !== linkId) ||
      data.orderCode !== orderCode ||
      data.amount !== amount ||
      !Array.isArray(data.transactions) ||
      typeof result.signature !== 'string' ||
      !/^[0-9a-f]{64}$/i.test(result.signature) ||
      !Number.isSafeInteger(data.amountPaid) ||
      data.amountPaid < 0 ||
      !timingSafeEqual(
        this.signature(data, this.required('PAYOS_COLLECTION_CHECKSUM_KEY')),
        Buffer.from(result.signature, 'hex'),
      )
    )
      throw unavailable();

    const transfers: CollectionWebhook[] = [];
    for (const item of data.transactions) {
      if (
        !Number.isSafeInteger(item?.amount) ||
        item.amount <= 0 ||
        typeof item.reference !== 'string' ||
        !item.reference.trim() ||
        !normalizeAccountNumber(item.accountNumber)
      )
        throw unavailable();
      transfers.push({
        orderCode,
        paymentLinkId: data.id,
        amount: item.amount,
        reference: item.reference,
        accountNumber: normalizeAccountNumber(item.accountNumber),
        ...(normalizeAccountNumber(item.virtualAccountNumber) && {
          virtualAccountNumber: normalizeAccountNumber(
            item.virtualAccountNumber,
          ),
        }),
        currency: 'VND',
        code: '00',
      });
    }
    return {
      status: String(data.status),
      amountPaid: Number(data.amountPaid),
      transfers,
    };
  }

  verifyWebhook(body: unknown): CollectionWebhook {
    const checksumKey = this.required('PAYOS_COLLECTION_CHECKSUM_KEY');
    const webhook = body as {
      data?: Record<string, unknown>;
      signature?: unknown;
    } | null;
    const data = webhook?.data;
    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data) ||
      typeof webhook?.signature !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(webhook.signature) ||
      Object.values(data).some(
        (value) => value !== null && typeof value === 'object',
      ) ||
      !timingSafeEqual(
        this.signature(data, checksumKey),
        Buffer.from(webhook.signature, 'hex'),
      )
    ) {
      throw new UnauthorizedException('Chữ ký thông báo payOS không hợp lệ.');
    }
    const {
      orderCode,
      amount,
      currency,
      paymentLinkId,
      accountNumber,
      virtualAccountNumber,
      reference,
      code,
    } = data;
    if (
      typeof orderCode !== 'number' ||
      !Number.isSafeInteger(orderCode) ||
      orderCode <= 0 ||
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      currency !== 'VND' ||
      typeof paymentLinkId !== 'string' ||
      !paymentLinkId ||
      !normalizeAccountNumber(accountNumber) ||
      typeof reference !== 'string' ||
      !reference ||
      typeof code !== 'string'
    ) {
      throw new BadRequestException('Dữ liệu thông báo payOS không hợp lệ.');
    }
    return {
      orderCode,
      amount,
      currency,
      paymentLinkId,
      accountNumber: normalizeAccountNumber(accountNumber),
      ...(normalizeAccountNumber(virtualAccountNumber) && {
        virtualAccountNumber: normalizeAccountNumber(virtualAccountNumber),
      }),
      reference,
      code,
    };
  }

  private required(name: string): string {
    const value = this.config.get<string>(name)?.trim();
    if (!value)
      throw new ServiceUnavailableException(
        'Kênh thu payOS chưa được cấu hình.',
      );
    return value;
  }

  private signature(data: Record<string, unknown>, key: string): Buffer {
    const message = Object.keys(data)
      .sort()
      .map((name) => {
        const value = data[name];
        if (Array.isArray(value)) {
          const sorted = value.map((entry) =>
            Object.fromEntries(
              Object.keys(entry)
                .sort()
                .map((key) => [key, entry[key]]),
            ),
          );
          return `${name}=${JSON.stringify(sorted)}`;
        }
        return `${name}=${value == null || value === 'null' || value === 'undefined' ? '' : String(value)}`;
      })
      .join('&');
    return createHmac('sha256', key).update(message).digest();
  }
}
