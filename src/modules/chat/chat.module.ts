import { ChatReportEvidenceReader } from './services/chat-report-evidence.reader';
import { AuthModule } from '../auth/auth.module';
import { ChatSubscriptionResolver } from './chat-subscription.resolver';
import { ChatUpdatesService } from './services/chat-updates.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsModule } from '../settings/settings.module';
import { ChatMessageService } from './services/chat-message.service';
import { Module } from '@nestjs/common';
import { ChatResolver } from './chat.resolver';
import { ChatHistoryService } from './services/chat-history.service';

@Module({
  exports: [ChatUpdatesService, ChatReportEvidenceReader],
  imports: [AuthModule, SettingsModule, NotificationsModule],
  providers: [ChatResolver, ChatHistoryService, ChatMessageService, ChatSubscriptionResolver, ChatUpdatesService, ChatReportEvidenceReader],
})
export class ChatModule {}
