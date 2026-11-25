import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { generateKeyPairSync } from 'node:crypto';
import { AssistantTokenService } from './assistant-token.service';

describe('AssistantTokenService', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const jwt = new JwtService();

  it('issues a short-lived chat credential scoped to the verified actor', () => {
    const service = new AssistantTokenService(new ConfigService({
      ASSISTANT_ENABLED: true,
      ASSISTANT_PRIVATE_KEY: privateKey,
    }));
    const { accessToken, expiresAt } = service.issue('owner-id');
    const claims = jwt.verify(accessToken, {
      publicKey, algorithms: ['RS256'], issuer: 'routeshare', audience: 'routeshare-assistant-chat',
    });
    expect(claims).toMatchObject({ sub: 'owner-id', scope: 'assistant:chat' });
    expect(claims.exp - claims.iat).toBe(900);
    expect(expiresAt.getTime()).toBe(claims.exp * 1000);
    expect(() => jwt.verify(accessToken, { secret: 'ordinary-access-token-secret', algorithms: ['HS256'] }))
      .toThrow();
  });

  it('refuses to mint a credential when disabled', () => {
    const service = new AssistantTokenService(new ConfigService({ ASSISTANT_ENABLED: false }));
    expect(() => service.issue('owner-id')).toThrow('Trợ lý AI hiện chưa khả dụng.');
  });
});
