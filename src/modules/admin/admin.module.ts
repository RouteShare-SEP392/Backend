import { Module } from '@nestjs/common';
import { AdminResolver } from './admin.resolver';
import { AdminReadService } from './services/admin-read.service';
import { AdminConductService } from './services/admin-conduct.service';
import { ConductResolver } from '../conduct/conduct.resolver';
import { ConductService } from '../conduct/conduct.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({ imports: [NotificationsModule], providers: [AdminResolver, AdminReadService, AdminConductService, ConductResolver, ConductService] })
export class AdminModule {}
