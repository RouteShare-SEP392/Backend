import { Module } from '@nestjs/common';
import { WalletLedgerService } from './services/accounts/wallet-ledger.service';
import { WalletAccountService } from './services/accounts/wallet-account.service';
import { WalletsResolver } from './wallets.resolver';
import { PayosPayoutClient } from './services/payos/payos-payout-client.service';
import { PayosCollectionClient } from './services/payos/payos-collection-client.service';
import { WalletTopupReceiptService } from './services/topups/wallet-topup-receipt.service';
import { WalletTopupRequestService } from './services/topups/wallet-topup-request.service';
import { PayosWebhookController } from './payos-webhook.controller';
import { WalletBankAccountService } from './services/payouts/wallet-bank-account.service';
import { WalletEventStream } from './queues/wallet-event-stream';
import { WalletOutboxDispatcher } from './queues/wallet-outbox-dispatcher';
import { WalletOutboxWorker } from './queues/wallet-outbox-worker';
import { WalletTopupReconciliationWorker } from './queues/wallet-topup-reconciliation.worker';

@Module({
  controllers: [PayosWebhookController],
  providers: [
    WalletLedgerService,
    WalletAccountService,
    WalletsResolver,
    PayosPayoutClient,
    PayosCollectionClient,
    WalletTopupReceiptService,
    WalletTopupRequestService,
    WalletBankAccountService,
    WalletEventStream,
    WalletOutboxDispatcher,
    WalletOutboxWorker,
    WalletTopupReconciliationWorker,
  ],
  exports: [WalletLedgerService],
})
export class WalletsModule {}
