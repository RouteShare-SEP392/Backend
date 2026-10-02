import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FirebaseNotificationService } from './firebase-notification.service';
import { UserPushToken } from './entities/user-push-token.entity';
import * as messaging from 'firebase-admin/messaging';

jest.mock('firebase-admin/app', () => ({
  getApps: jest.fn(() => [{ name: '[DEFAULT]' }]),
  initializeApp: jest.fn(),
  cert: jest.fn(),
}));

jest.mock('firebase-admin/messaging', () => {
  const sendEachForMulticastMock = jest.fn();
  return {
    getMessaging: jest.fn(() => ({
      sendEachForMulticast: sendEachForMulticastMock,
    })),
  };
});

describe('FirebaseNotificationService', () => {
  let service: FirebaseNotificationService;
  let pushTokenRepo: jest.Mocked<Repository<UserPushToken>>;

  beforeEach(async () => {
    pushTokenRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FirebaseNotificationService,
        {
          provide: getRepositoryToken(UserPushToken),
          useValue: pushTokenRepo,
        },
      ],
    }).compile();

    service = module.get<FirebaseNotificationService>(FirebaseNotificationService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('registerToken', () => {
    it('should create and save a new push token if not existing', async () => {
      pushTokenRepo.findOne.mockResolvedValue(null);
      pushTokenRepo.create.mockReturnValue({
        userId: 'user-1',
        token: 'token-abc',
        deviceType: 'android',
      } as any);
      pushTokenRepo.save.mockResolvedValue({} as any);

      const result = await service.registerToken('user-1', 'token-abc', 'android');

      expect(result).toBe(true);
      expect(pushTokenRepo.create).toHaveBeenCalledWith({
        userId: 'user-1',
        token: 'token-abc',
        deviceType: 'android',
      });
      expect(pushTokenRepo.save).toHaveBeenCalled();
    });

    it('should update existing token to new user on account switch', async () => {
      const existing = {
        id: 'token-id-1',
        userId: 'user-old',
        token: 'token-shared',
        deviceType: 'ios',
      } as UserPushToken;

      pushTokenRepo.findOne.mockResolvedValue(existing);
      pushTokenRepo.save.mockResolvedValue({} as any);

      const result = await service.registerToken('user-new', 'token-shared', 'ios');

      expect(result).toBe(true);
      expect(existing.userId).toBe('user-new');
      expect(pushTokenRepo.save).toHaveBeenCalledWith(existing);
    });
  });

  describe('unregisterToken', () => {
    it('should delete token from database', async () => {
      pushTokenRepo.delete.mockResolvedValue({ affected: 1 } as any);

      const result = await service.unregisterToken('token-to-delete');

      expect(result).toBe(true);
      expect(pushTokenRepo.delete).toHaveBeenCalledWith({ token: 'token-to-delete' });
    });
  });

  describe('sendToUsers', () => {
    it('should query tokens and send multicast FCM push', async () => {
      pushTokenRepo.find.mockResolvedValue([
        { token: 'token-1', userId: 'user-1' },
        { token: 'token-2', userId: 'user-2' },
      ] as any);

      const mockSend = (messaging.getMessaging() as any).sendEachForMulticast as jest.Mock;
      mockSend.mockResolvedValue({
        successCount: 2,
        failureCount: 0,
        responses: [{ success: true }, { success: true }],
      });

      await service.sendToUsers(['user-1', 'user-2'], {
        title: 'Nhắc nhở',
        body: 'Sắp tới giờ xuất phát',
        data: { tripId: 'trip-123' },
      });

      expect(pushTokenRepo.find).toHaveBeenCalled();
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          tokens: ['token-1', 'token-2'],
          notification: {
            title: 'Nhắc nhở',
            body: 'Sắp tới giờ xuất phát',
          },
          data: expect.objectContaining({ tripId: 'trip-123' }),
        }),
      );
    });

    it('should clean up invalid tokens when FCM returns token-not-registered error', async () => {
      pushTokenRepo.find.mockResolvedValue([
        { token: 'token-valid', userId: 'user-1' },
        { token: 'token-stale', userId: 'user-2' },
      ] as any);

      const mockSend = (messaging.getMessaging() as any).sendEachForMulticast as jest.Mock;
      mockSend.mockResolvedValue({
        successCount: 1,
        failureCount: 1,
        responses: [
          { success: true },
          {
            success: false,
            error: { code: 'messaging/registration-token-not-registered' },
          },
        ],
      });

      await service.sendToUsers(['user-1', 'user-2'], {
        title: 'Nhắc nhở',
        body: 'Thông báo',
      });

      expect(pushTokenRepo.delete).toHaveBeenCalledWith(
        expect.objectContaining({
          token: expect.anything(),
        }),
      );
    });
  });
});
