import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { SmsService } from './sms.service';

describe('SmsService', () => {
  let service: SmsService;
  let configService: Partial<ConfigService>;

  beforeEach(async () => {
    configService = {
      get: jest.fn().mockReturnValue('mock_speedsms_token'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SmsService,
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get<SmsService>(SmsService);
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
    it('should handle successful speedSMS response or dev fallback', async () => {
      // Mock global fetch
      global.fetch = jest.fn().mockResolvedValue({
        json: jest.fn().mockResolvedValue({
          status: 'success',
          data: { tranId: 9999 },
        }),
      } as any);

      const result = await service.sendOtp('0912345678', '123456');
      expect(result.success).toBe(true);
    });
  });
});
