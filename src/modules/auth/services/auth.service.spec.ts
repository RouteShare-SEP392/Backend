import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException, BadRequestException, ConflictException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { UsersService } from '../../users/services/users.service';
import { RedisService } from '../../../core/redis/redis.service';
import { MailService } from '../../../core/mail/mail.service';
import { SmsService } from '../../../core/sms/sms.service';
import { UserRole } from '../../users/enums/user-role.enum';
import { UserStatus } from '../../users/enums/user-status.enum';

describe('AuthService', () => {
  let service: AuthService;
  let usersService: Partial<UsersService>;
  let jwtService: Partial<JwtService>;
  let configService: Partial<ConfigService>;
  let redisService: Partial<RedisService>;
  let mailService: Partial<MailService>;
  let smsService: Partial<SmsService>;

  const mockUser = {
    id: 'uuid-1234',
    phone: '0987654321',
    email: 'test@routeshare.vn',
    passwordHash: '',
    fullName: 'Nguyễn Văn A',
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
    ratingAsDriver: 5.0,
    ratingAsPassenger: 5.0,
    totalRidesAsDriver: 0,
    totalRidesAsPassenger: 0,
    isPhoneVerified: true,
    isIdentityVerified: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeAll(async () => {
    mockUser.passwordHash = await bcrypt.hash('password123', 10);
  });

  beforeEach(async () => {
    usersService = {
      create: jest.fn().mockResolvedValue(mockUser as any),
      findByEmailOrPhone: jest.fn(),
      findByPhone: jest.fn().mockResolvedValue(null),
      findByEmail: jest.fn().mockResolvedValue(null),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mock.jwt.token'),
    };

    configService = {
      get: jest.fn((key: string, defaultValue?: any) => defaultValue || 'mock-value'),
    };

    redisService = {
      checkRateLimit: jest.fn().mockResolvedValue({ allowed: true, remaining: 5 }),
      checkDailyRateLimit: jest.fn().mockResolvedValue({ allowed: true, remaining: 5 }),
      checkCooldown: jest.fn().mockResolvedValue({ allowed: true, waitSeconds: 0 }),
      setOtp: jest.fn().mockResolvedValue(undefined),
      verifyOtp: jest.fn().mockResolvedValue(true),
      recordFailedOtpAttempt: jest.fn().mockResolvedValue({ allowed: true, remaining: 4 }),
      resetFailedOtpAttempts: jest.fn().mockResolvedValue(undefined),
      deleteOtp: jest.fn().mockResolvedValue(undefined),
    };

    mailService = {
      sendOtpEmail: jest.fn().mockResolvedValue(undefined),
    };

    smsService = {
      normalizePhoneNumber: jest.fn((p: string) => {
        let clean = p.trim().replace(/[\s.-]/g, '');
        if (clean.startsWith('+84')) clean = '0' + clean.substring(3);
        return clean;
      }),
      sendOtp: jest.fn().mockResolvedValue({ success: true, tranId: 9999 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: configService },
        { provide: RedisService, useValue: redisService },
        { provide: MailService, useValue: mailService },
        { provide: SmsService, useValue: smsService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('requestRegisterOtp', () => {
    it('should generate OTP, store in Redis, and send email', async () => {
      const result = await service.requestRegisterOtp('test@routeshare.vn', '0987654321');

      expect(result.success).toBe(true);
      expect(redisService.setOtp).toHaveBeenCalled();
      expect(mailService.sendOtpEmail).toHaveBeenCalled();
    });

    it('should reject if daily rate limit is exceeded (max 5 times/day)', async () => {
      (redisService.checkDailyRateLimit as jest.Mock).mockResolvedValue({ allowed: false, remaining: 0 });

      await expect(service.requestRegisterOtp('test@routeshare.vn')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('signUp', () => {
    it('should successfully register a user when OTP is valid', async () => {
      const result = await service.signUp({
        fullName: 'Nguyễn Văn A',
        email: 'test@routeshare.vn',
        phone: '0987654321',
        password: 'password123',
        otp: '123456',
      });

      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.user).toEqual(mockUser);
      expect(usersService.create).toHaveBeenCalled();
    });

    it('should successfully register a user without phone but with valid email OTP', async () => {
      const result = await service.signUp({
        fullName: 'Nguyễn Văn A',
        email: 'test2@routeshare.vn',
        password: 'password123',
        otp: '123456',
      });

      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.user).toEqual(mockUser);
      expect(usersService.create).toHaveBeenCalled();
    });

    it('should throw UnauthorizedException if OTP is invalid', async () => {
      (redisService.verifyOtp as jest.Mock).mockResolvedValue(false);

      await expect(
        service.signUp({
          fullName: 'Nguyễn Văn A',
          email: 'test@routeshare.vn',
          phone: '0987654321',
          password: 'password123',
          otp: 'wrong-otp',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw BadRequestException if password is shorter than 8 chars', async () => {
      await expect(
        service.signUp({
          fullName: 'Nguyễn Văn A',
          email: 'test@routeshare.vn',
          phone: '0987654321',
          password: 'short',
          otp: '123456',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should accept exact 8-char password boundary and reject empty password, duplicate email/phone, or empty OTP', async () => {
      const base = {
        fullName: 'Nguyễn Văn A',
        email: 'test@routeshare.vn',
        password: 'Pass1234',
        otp: '123456',
      };
      await expect(service.signUp(base)).resolves.toMatchObject({ accessToken: 'mock.jwt.token' });
      await expect(service.signUp({ ...base, password: '' })).rejects.toThrow(
        new BadRequestException('Mật khẩu phải có ít nhất 8 ký tự.'),
      );
      (usersService.findByEmail as jest.Mock).mockResolvedValueOnce(mockUser);
      await expect(service.signUp(base)).rejects.toThrow(
        new ConflictException('Email này đã được sử dụng.'),
      );
      (usersService.findByPhone as jest.Mock).mockResolvedValueOnce(mockUser);
      await expect(service.signUp({ ...base, phone: '0909999999' })).rejects.toThrow(
        new ConflictException('Số điện thoại này đã được đăng ký.'),
      );
      await expect(service.signUp({ ...base, otp: '' })).rejects.toThrow(
        new BadRequestException('Vui lòng nhập mã xác thực OTP.'),
      );
    });
  });

  describe('signIn', () => {
    it('should return token and user on successful sign-in with phone', async () => {
      (usersService.findByEmailOrPhone as jest.Mock).mockResolvedValue(mockUser);

      const result = await service.signIn({
        identifier: '0987654321',
        password: 'password123',
      });

      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.user).toEqual(mockUser);
    });

    it('should look up email case-insensitively', async () => {
      (usersService.findByEmailOrPhone as jest.Mock).mockResolvedValue(mockUser);

      await service.signIn({
        identifier: '  Test.User@Gmail.COM ',
        password: 'password123',
      });

      expect(usersService.findByEmailOrPhone).toHaveBeenCalledWith('test.user@gmail.com');
    });

    it('should throw UnauthorizedException for wrong password', async () => {
      (usersService.findByEmailOrPhone as jest.Mock).mockResolvedValue(mockUser);

      await expect(
        service.signIn({
          identifier: '0987654321',
          password: 'wrongpassword',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('requestPhoneVerificationOtp', () => {
    it('should send SMS OTP when phone is valid and within rate limits', async () => {
      const result = await service.requestPhoneVerificationOtp('uuid-1234', '0912345678');

      expect(result.success).toBe(true);
      expect(redisService.setOtp).toHaveBeenCalledWith('phone_verify', '0912345678', expect.any(String), 300);
      expect(smsService.sendOtp).toHaveBeenCalledWith('0912345678', expect.any(String));
    });

    it('should reject invalid Vietnamese phone number format', async () => {
      await expect(
        service.requestPhoneVerificationOtp('uuid-1234', '12345'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject if phone already belongs to another user', async () => {
      (usersService.findByPhone as jest.Mock).mockResolvedValue({ id: 'different-uuid' });

      await expect(
        service.requestPhoneVerificationOtp('uuid-1234', '0912345678'),
      ).rejects.toThrow();
    });

    it('should reject if daily rate limit is exceeded (max 5/day)', async () => {
      (redisService.checkDailyRateLimit as jest.Mock).mockResolvedValue({ allowed: false, remaining: 0 });

      await expect(
        service.requestPhoneVerificationOtp('uuid-1234', '0912345678'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject if cooldown has not expired (< 60s)', async () => {
      (redisService.checkCooldown as jest.Mock).mockResolvedValue({ allowed: false, waitSeconds: 45 });

      await expect(
        service.requestPhoneVerificationOtp('uuid-1234', '0912345678'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException in production if SMS delivery fails', async () => {
      (configService.get as jest.Mock).mockImplementation((key: string) => {
        if (key === 'NODE_ENV') return 'production';
        return 'mock-value';
      });
      (smsService.sendOtp as jest.Mock).mockResolvedValue({ success: false, message: 'SpeedSMS error' });

      await expect(
        service.requestPhoneVerificationOtp('uuid-1234', '0912345678'),
      ).rejects.toThrow(BadRequestException);
      expect(redisService.deleteOtp).toHaveBeenCalledWith('phone_verify', '0912345678');
    });
  });

  describe('verifyPhone', () => {
    it('should verify OTP and update user phone and isPhoneVerified to true', async () => {
      const updatedUser = { ...mockUser, phone: '0912345678', isPhoneVerified: true };
      usersService.updateVerifiedPhone = jest.fn().mockResolvedValue(updatedUser);

      const result = await service.verifyPhone('uuid-1234', '0912345678', '123456');

      expect(result.isPhoneVerified).toBe(true);
      expect(result.phone).toBe('0912345678');
      expect(usersService.updateVerifiedPhone).toHaveBeenCalledWith('uuid-1234', '0912345678');
    });

    it('should throw BadRequestException with remaining attempts when OTP is invalid', async () => {
      (redisService.verifyOtp as jest.Mock).mockResolvedValue(false);
      (redisService.recordFailedOtpAttempt as jest.Mock).mockResolvedValue({ allowed: true, remaining: 4 });

      await expect(
        service.verifyPhone('uuid-1234', '0912345678', '999999'),
      ).rejects.toThrow('Bạn còn 4 lần thử');
    });

    it('should invalidate challenge and lock out when failed attempts reach 5', async () => {
      (redisService.verifyOtp as jest.Mock).mockResolvedValue(false);
      (redisService.recordFailedOtpAttempt as jest.Mock).mockResolvedValue({ allowed: false, remaining: 0 });

      await expect(
        service.verifyPhone('uuid-1234', '0912345678', '999999'),
      ).rejects.toThrow('Bạn đã nhập sai mã OTP quá 5 lần');
    });
  });
});
