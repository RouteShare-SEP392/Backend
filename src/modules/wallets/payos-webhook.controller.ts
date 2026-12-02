import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { PayosCollectionClient } from './services/payos/payos-collection-client.service';
import { WalletTopupReceiptService } from './services/topups/wallet-topup-receipt.service';

@Controller('wallets/payos')
export class PayosWebhookController {
  constructor(
    private readonly payos: PayosCollectionClient,
    private readonly receipts: WalletTopupReceiptService,
  ) {}

  @Post('collection-webhook')
  @HttpCode(200)
  async collectionWebhook(@Body() body: unknown) {
    await this.receipts.record(this.payos.verifyWebhook(body));
    return { received: true };
  }
}
