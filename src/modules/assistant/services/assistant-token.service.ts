import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

const CHAT_TTL_SECONDS = 15 * 60;

@Injectable()
export class AssistantTokenService {
  private readonly jwt = new JwtService();

  constructor(private readonly config: ConfigService) {}

  issue(actorId: string): { accessToken: string; expiresAt: Date } {
    const privateKey = this.config.get<string>('ASSISTANT_PRIVATE_KEY');
    if (this.config.get<boolean>('ASSISTANT_ENABLED') !== true || !privateKey) {
      throw new ServiceUnavailableException('Trợ lý AI hiện chưa khả dụng.');
    }

    const issuedAt = Math.floor(Date.now() / 1000);
    const accessToken = this.jwt.sign(
      { scope: 'assistant:chat', iat: issuedAt },
      {
        privateKey,
        algorithm: 'RS256',
        issuer: 'routeshare',
        audience: 'routeshare-assistant-chat',
        subject: actorId,
        expiresIn: CHAT_TTL_SECONDS,
      },
    );
    return { accessToken, expiresAt: new Date((issuedAt + CHAT_TTL_SECONDS) * 1000) };
  }
}
