import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { UserRole } from '../users/enums/user-role.enum';
import { UserStatus } from '../users/enums/user-status.enum';

describe('AuthService', () => {
  let service: AuthService;
  let usersService: Partial<UsersService>;
  let jwtService: Partial<JwtService>;
  let configService: Partial<ConfigService>;

  const mockUser = {
    id: 'uuid-1234',
    phoneNumber: '0987654321',
    email: 'test@routeshare.vn',
    passwordHash: '',
    role: UserRole.PASSENGER,
    status: UserStatus.ACTIVE,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeAll(async () => {
    mockUser.passwordHash = await bcrypt.hash('Password123!', 10);
  });

  beforeEach(async () => {
    usersService = {
      create: jest.fn().mockResolvedValue(mockUser),
      findByEmailOrPhone: jest.fn(),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mock.jwt.token'),
    };

    configService = {
      get: jest.fn().mockReturnValue('mock-secret-key'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('signUp', () => {
    it('should hash password and create a new user with token', async () => {
      const result = await service.signUp({
        phoneNumber: '0987654321',
        fullName: 'Nguyen Van A',
        password: 'Password123!',
        email: 'test@routeshare.vn',
      });

      expect(usersService.create).toHaveBeenCalled();
      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.user.phoneNumber).toBe('0987654321');
    });
  });

  describe('signIn', () => {
    it('should return token if credentials are valid', async () => {
      (usersService.findByEmailOrPhone as jest.Mock).mockResolvedValue(mockUser);

      const result = await service.signIn({
        emailOrPhone: '0987654321',
        password: 'Password123!',
      });

      expect(result.accessToken).toBe('mock.jwt.token');
      expect(result.user.id).toBe(mockUser.id);
    });

    it('should throw UnauthorizedException if user not found', async () => {
      (usersService.findByEmailOrPhone as jest.Mock).mockResolvedValue(null);

      await expect(
        service.signIn({
          emailOrPhone: '0000000000',
          password: 'Password123!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException if password does not match', async () => {
      (usersService.findByEmailOrPhone as jest.Mock).mockResolvedValue(mockUser);

      await expect(
        service.signIn({
          emailOrPhone: '0987654321',
          password: 'WrongPassword!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException if user has no passwordHash (Google OAuth account)', async () => {
      const oauthUser = { ...mockUser, passwordHash: null as any };
      (usersService.findByEmailOrPhone as jest.Mock).mockResolvedValue(oauthUser);

      await expect(
        service.signIn({
          emailOrPhone: 'oauth@gmail.com',
          password: 'AnyPassword123',
        }),
      ).rejects.toThrow('Email này đã được đăng ký bằng tài khoản Google. Vui lòng đăng nhập bằng Google.');
    });
  });
});
