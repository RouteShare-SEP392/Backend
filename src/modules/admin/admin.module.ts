import { Module } from '@nestjs/common';
import { AdminResolver } from './admin.resolver';
import { AdminReadService } from './services/admin-read.service';
import { AdminConductService } from './services/admin-conduct.service';

@Module({ providers: [AdminResolver, AdminReadService, AdminConductService] })
export class AdminModule {}
