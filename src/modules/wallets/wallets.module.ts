import { Module } from '@nestjs/common';
import { WalletLedgerService } from './services/wallet-ledger.service';
import { WalletAccountService } from './services/wallet-account.service';
import { WalletsResolver } from './wallets.resolver';
import { PayosPayoutClient } from './services/payos-payout-client.service';
import { PayosCollectionClient } from './services/payos-collection-client.service';
import { WalletEventStream } from './queues/wallet-event-stream';
import { WalletOutboxDispatcher } from './queues/wallet-outbox-dispatcher';
import { WalletOutboxWorker } from './queues/wallet-outbox-worker';

@Module({
  providers: [
    WalletLedgerService,
    WalletAccountService,
    WalletsResolver,
    PayosPayoutClient,
    PayosCollectionClient,
    WalletEventStream,
    WalletOutboxDispatcher,
    WalletOutboxWorker,
  ],
  exports: [WalletLedgerService],
})
export class WalletsModule {}
