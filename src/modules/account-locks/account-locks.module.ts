import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { AccountLocksResolver } from './account-locks.resolver';
import { AccountLockSettler } from './services/account-lock-settler.service';
import { AccountLockService } from './services/account-lock.service';

@Module({
  imports: [NotificationsModule],
  providers: [AccountLocksResolver, AccountLockService, AccountLockSettler],
})
export class AccountLocksModule {}
