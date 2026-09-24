import { Module } from '@nestjs/common';
import { RoutingService } from './routing.service';
import { RoutingResolver } from './routing.resolver';

@Module({
  providers: [RoutingService, RoutingResolver],
  exports: [RoutingService],
})
export class RoutingModule {}
