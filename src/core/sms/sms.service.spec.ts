import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { SmsService } from './sms.service';

describe('SmsService', () => {
  let service: SmsService;
  let configService: { get: jest.Mock };

  const createModule = async (token = 'mock_speedsms_token', nodeEnv = 'test') => {
    configService = {
      get: jest.fn((key: string, defaultValue?: any) => {
        if (key === 'SPEEDSMS_ACCESS_TOKEN') return token;
        if (key === 'NODE_ENV') return nodeEnv;
        return defaultValue;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SmsService,
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    return module.get<SmsService>(SmsService);
  };

  beforeEach(async () => {
    service = await createModule();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('normalizePhoneNumber', () => {
    it('should normalize +84 phone to 0xxxxxxxxx', () => {
      expect(service.normalizePhoneNumber('+84912345678')).toBe('0912345678');
    });

    it('should normalize 84 phone to 0xxxxxxxxx', () => {
      expect(service.normalizePhoneNumber('84912345678')).toBe('0912345678');
    });

    it('should keep standard 0xxxxxxxxx phone', () => {
      expect(service.normalizePhoneNumber('0912345678')).toBe('0912345678');
    });
  });

  describe('sendOtp', () => {
    it('should return success when SpeedSMS responds with status success', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({
          status: 'success',
          data: { tranId: 9999 },
        }),
      } as any);

      const result = await service.sendOtp('0912345678', '123456');
      expect(result.success).toBe(true);
      expect(result.tranId).toBe(9999);
    });

    it('should return success: false when SpeedSMS returns error status', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({
          status: 'error',
          message: 'sender not found',
        }),
      } as any);

      const result = await service.sendOtp('0912345678', '123456');
      expect(result.success).toBe(false);
      expect(result.message).toContain('sender not found');
    });

    it('should return success: false in production when token is missing', async () => {
      const prodService = await createModule('', 'production');
      jest.spyOn((prodService as any).logger, 'error').mockImplementation(() => {});
      const result = await prodService.sendOtp('0912345678', '123456');

      expect(result.success).toBe(false);
      expect(result.message).toContain('Dịch vụ gửi SMS chưa được cấu hình');
    });

    it('should return success: false in production when network fails', async () => {
      const prodService = await createModule('mock_token', 'production');
      jest.spyOn((prodService as any).logger, 'error').mockImplementation(() => {});
      global.fetch = jest.fn().mockRejectedValue(new Error('Connection timed out'));

      const result = await prodService.sendOtp('0912345678', '123456');
      expect(result.success).toBe(false);
      expect(result.message).toContain('Không thể kết nối đến cổng dịch vụ SMS');
    });
  });
});
