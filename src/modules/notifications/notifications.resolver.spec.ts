import { Test, TestingModule } from '@nestjs/testing';
import { NotificationsResolver } from './notifications.resolver';
import { FirebaseNotificationService } from './services/firebase-notification.service';

describe('NotificationsResolver', () => {
  let resolver: NotificationsResolver;
  let service: jest.Mocked<FirebaseNotificationService>;

  beforeEach(async () => {
    service = {
      registerToken: jest.fn().mockResolvedValue(true),
      unregisterToken: jest.fn().mockResolvedValue(true),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsResolver,
        {
          provide: FirebaseNotificationService,
          useValue: service,
        },
      ],
    }).compile();

    resolver = module.get<NotificationsResolver>(NotificationsResolver);
  });

  it('should call registerToken with current user id', async () => {
    const result = await resolver.registerPushToken('user-1', 'token-123', 'android');

    expect(result).toBe(true);
    expect(service.registerToken).toHaveBeenCalledWith('user-1', 'token-123', 'android');
  });

  it('should call unregisterToken with token', async () => {
    const result = await resolver.unregisterPushToken('user-1', 'token-123');

    expect(result).toBe(true);
    expect(service.unregisterToken).toHaveBeenCalledWith('user-1', 'token-123');
  });

  it('should call sendToUsers with current user id', async () => {
    service.sendToUsers = jest.fn().mockResolvedValue(undefined);

    const result = await resolver.sendTestNotification('user-1', 'Tiêu đề', 'Nội dung');

    expect(result).toBe(true);
    expect(service.sendToUsers).toHaveBeenCalledWith(
      ['user-1'],
      expect.objectContaining({
        title: 'Tiêu đề',
        body: 'Nội dung',
      }),
    );
  });
});
