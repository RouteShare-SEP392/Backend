import { readMessagingConfig } from './messaging-config.service';

describe('messaging configuration', () => {
  it('does not require broker credentials for API but requires them for worker', () => {
    expect(readMessagingConfig({}).role).toBe('api');
    expect(() => readMessagingConfig({ APP_ROLE: 'worker' })).toThrow();
    expect(() => readMessagingConfig({ APP_ROLE: 'worker', AMQP_URL: 'amqp://localhost', AMQP_PREFETCH: '0' })).toThrow();
  });
});
