import { Module } from '@nestjs/common';
import { WalletHistoryService } from './services/accounts/wallet-history.service';
import { BullModule } from '@nestjs/bullmq';
import {
  WALLET_WORK_QUEUE,
  WalletWorkProcessor,
  WalletWorkScheduler,
} from './queues/wallet-work.processor';
import { WalletLedgerService } from './services/accounts/wallet-ledger.service';
import { BookingWalletHoldService } from './services/accounts/booking-wallet-hold.service';
import { WalletAccountService } from './services/accounts/wallet-account.service';
import { WalletsResolver } from './wallets.resolver';
import { PayosPayoutClient } from './services/payos/payos-payout-client.service';
import { PayosCollectionClient } from './services/payos/payos-collection-client.service';
import { WalletTopupReceiptService } from './services/topups/wallet-topup-receipt.service';
import { WalletTopupRequestService } from './services/topups/wallet-topup-request.service';
import { PayosWebhookController } from './payos-webhook.controller';
import { WalletBankAccountService } from './services/payouts/wallet-bank-account.service';
import { CassoAccountLookupService } from './services/payouts/casso-account-lookup.service';
import { WalletEventStream } from './queues/wallet-event-stream';
import { WalletOutboxDispatcher } from './queues/wallet-outbox-dispatcher';
import { WalletOutboxWorker } from './queues/wallet-outbox-worker';
import { WalletTopupReconciliationWorker } from './queues/wallet-topup-reconciliation.worker';
import { WalletPayoutWorker } from './queues/wallet-payout.worker';
import { WalletWithdrawalRequestService } from './services/payouts/wallet-withdrawal-request.service';
import { SettingsModule } from '../settings/settings.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { WalletBalanceNotificationService } from './services/accounts/wallet-balance-notification.service';

@Module({
  imports: [
    SettingsModule,
    NotificationsModule,
    BullModule.registerQueue({ name: WALLET_WORK_QUEUE }),
  ],
  controllers: [PayosWebhookController],
  providers: [
    WalletHistoryService,
    WalletLedgerService,
    BookingWalletHoldService,
    WalletBalanceNotificationService,
    WalletAccountService,
    WalletsResolver,
    PayosPayoutClient,
    PayosCollectionClient,
    WalletTopupReceiptService,
    WalletTopupRequestService,
    WalletBankAccountService,
    CassoAccountLookupService,
    WalletEventStream,
    WalletOutboxDispatcher,
    WalletOutboxWorker,
    WalletTopupReconciliationWorker,
    WalletWithdrawalRequestService,
    WalletPayoutWorker,
    WalletWorkProcessor,
    WalletWorkScheduler,
  ],
  exports: [WalletLedgerService, BookingWalletHoldService],
})
export class WalletsModule {}
