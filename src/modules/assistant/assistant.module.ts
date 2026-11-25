import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AssistantAuthResolver } from './assistant-auth.resolver';
import { AssistantTokenService } from './services/assistant-token.service';

@Module({
  imports: [AuthModule],
  providers: [AssistantAuthResolver, AssistantTokenService],
})
export class AssistantModule {}
