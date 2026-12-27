import { Module } from '@nestjs/common';
import { AdminResolver } from './admin.resolver';
import { AdminWalletFinanceResolver } from './admin-wallet-finance.resolver';
import { AdminWalletFinanceService } from './services/admin-wallet-finance.service';
import { AdminReadService } from './services/admin-read.service';
import { AdminWorkQueueService } from './services/admin-work-queue.service';
import { AdminOverviewService } from './services/admin-overview.service';
import { AdminConductService } from './services/admin-conduct.service';
import { ConductResolver } from '../conduct/conduct.resolver';
import { ConductService } from '../conduct/conduct.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({ imports: [NotificationsModule], providers: [AdminResolver, AdminReadService, AdminWorkQueueService, AdminOverviewService, AdminConductService, ConductResolver, ConductService, AdminWalletFinanceResolver, AdminWalletFinanceService] })
export class AdminModule {}
