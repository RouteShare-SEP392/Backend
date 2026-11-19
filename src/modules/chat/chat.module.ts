import { BookingIncidentReportResolver } from './booking-incident-report.resolver';
import { BookingIncidentReportService } from './services/booking-incident-report.service';
import { AuthModule } from '../auth/auth.module';
import { ChatSubscriptionResolver } from './chat-subscription.resolver';
import { ChatUpdatesService } from './services/chat-updates.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsModule } from '../settings/settings.module';
import { ChatMessageService } from './services/chat-message.service';
import { Module } from '@nestjs/common';
import { ChatResolver } from './chat.resolver';
import { ChatHistoryService } from './services/chat-history.service';

@Module({ exports: [ChatUpdatesService], imports: [AuthModule, SettingsModule, NotificationsModule], providers: [ChatResolver, ChatHistoryService, ChatMessageService, ChatSubscriptionResolver, ChatUpdatesService, BookingIncidentReportResolver, BookingIncidentReportService] })
export class ChatModule {}
