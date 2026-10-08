import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { UsersService } from '../users/users.service';
import { User } from '../users/entities/user.entity';
import { RedisService } from '../../core/redis/redis.service';
import { MailService } from '../../core/mail/mail.service';
import { SmsService } from '../../core/sms/sms.service';
import { SignUpInput } from './dto/sign-up.input';
import { SignInInput } from './dto/sign-in.input';
import { AuthResponse, GenericResponse, VerifyOtpResponse } from './dto/auth-response.dto';
import { ResetPasswordInput, CompleteGoogleOnboardingInput } from './dto/reset-password.input';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private googleClient: OAuth2Client;
  private readonly googleClientId: string;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly mailService: MailService,
    private readonly smsService: SmsService,
  ) {
    this.googleClientId = this.configService.get<string>(
      'GOOGLE_CLIENT_ID',
      '9029839848-5cnriouff5iosc0ek0p5i5169e0m091g.apps.googleusercontent.com',
    );
    this.googleClient = new OAuth2Client(this.googleClientId);
  }

  /**
   * Request OTP for Registration
   */
  async requestRegisterOtp(email: string, phone?: string): Promise<GenericResponse> {
    const cleanEmail = email.trim().toLowerCase();

    // Check daily rate limit: max 5 requests per day (86400s) via Redis
    const dailyLimit = await this.redisService.checkDailyRateLimit(cleanEmail, 5, 86400);
    if (!dailyLimit.allowed) {
      throw new BadRequestException('Bạn đã gửi quá số lần mã OTP cho phép (tối đa 5 lần/ngày). Vui lòng thử lại vào ngày mai.');
    }

    // Check cooldown: 60s
    const cooldown = await this.redisService.checkCooldown(`otp_cooldown:${cleanEmail}`, 60);
    if (!cooldown.allowed) {
      throw new BadRequestException(
        `Vui lòng chờ ${cooldown.waitSeconds} giây trước khi yêu cầu gửi lại mã xác thực.`,
      );
    }

    // Check uniqueness of email
    const existingEmail = await this.usersService.findByEmail(cleanEmail);
    if (existingEmail) {
      throw new ConflictException('Email này đã được sử dụng.');
    }

    // Check uniqueness of phone if provided (normalize first)
    if (phone) {
      const cleanPhone = this.smsService.normalizePhoneNumber(phone);
      const existingPhone = await this.usersService.findByPhone(cleanPhone);
      if (existingPhone) {
        throw new ConflictException('Số điện thoại này đã được đăng ký.');
      }
    }

    // Generate 6-digit OTP using CSPRNG
    const otp = crypto.randomInt(100000, 1000000).toString();

    // Save to Redis (5 minutes TTL)
    await this.redisService.setOtp('register', cleanEmail, otp, 300);

    // Send email via Gmail SMTP
    await this.mailService.sendOtpEmail(cleanEmail, otp, 'REGISTER');

    return {
      success: true,
      message: `Mã xác thực 6 số đã được gửi tới email ${cleanEmail}. Mã có hiệu lực trong 5 phút.`,
      cooldownSeconds: 60,
    };
  }

  /**
   * Complete Sign Up with verified OTP
   */
  async signUp(input: SignUpInput): Promise<AuthResponse> {
    const cleanEmail = input.email.trim().toLowerCase();
    const cleanPhone = input.phone ? this.smsService.normalizePhoneNumber(input.phone) : undefined;

    if (input.password.length < 8) {
      throw new BadRequestException('Mật khẩu phải có ít nhất 8 ký tự.');
    }

    // Check uniqueness of email
    const existingEmail = await this.usersService.findByEmail(cleanEmail);
    if (existingEmail) {
      throw new ConflictException('Email này đã được sử dụng.');
    }

    // Check uniqueness of phone if provided
    if (cleanPhone) {
      const existingPhone = await this.usersService.findByPhone(cleanPhone);
      if (existingPhone) {
        throw new ConflictException('Số điện thoại này đã được đăng ký.');
      }
    }

    // Verify OTP from Redis (Mandatory)
    if (!input.otp) {
      throw new BadRequestException('Vui lòng nhập mã xác thực OTP.');
    }

    const isOtpValid = await this.redisService.verifyOtp('register', cleanEmail, input.otp.trim());
    if (!isOtpValid) {
      throw new UnauthorizedException('Mã xác thực OTP không chính xác hoặc đã hết hạn.');
    }

    // Hash password with bcrypt
    const passwordHash = await bcrypt.hash(input.password, 10);

    // Create user in DB
    const user = await this.usersService.create({
      fullName: input.fullName.trim(),
      email: cleanEmail,
      phone: cleanPhone,
      passwordHash,
    });

    const accessToken = this.generateToken(user);

    return {
      accessToken,
      user,
      requiresOnboarding: false,
    };
  }


  /**
   * Sign In with Email OR Phone and Password
   */
  async signIn(input: SignInInput): Promise<AuthResponse> {
    let identifier = input.identifier.trim();
    // Normalize phone format if identifier looks like a phone number
    const isPhone = /^(0|\+84|84)[0-9]{8,11}$/.test(identifier.replace(/[\s.-]/g, ''));
    if (isPhone) {
      identifier = this.smsService.normalizePhoneNumber(identifier);
    } else {
      // Emails are stored lower-cased at sign-up; "Abc@Gmail.com" must still match.
      identifier = identifier.toLowerCase();
    }

    const user = await this.usersService.findByEmailOrPhone(identifier);

    if (!user) {
      throw new UnauthorizedException('Email/Số điện thoại hoặc mật khẩu không chính xác.');
    }

    const isMatch = await bcrypt.compare(input.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('Email/Số điện thoại hoặc mật khẩu không chính xác.');
    }

    const accessToken = this.generateToken(user);

    return {
      accessToken,
      user,
      requiresOnboarding: false,
    };
  }

  /**
   * Login with Google ID Token - Directly enters app, auto-creates user if not exists
   */
  async loginWithGoogle(idToken: string): Promise<AuthResponse> {
    let payload: any;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken,
        audience: this.googleClientId,
      });
      payload = ticket.getPayload();
    } catch (err: any) {
      this.logger.error(`Google token verification failed: ${err.message}`);
      throw new UnauthorizedException('Xác thực Google không thành công. Token không hợp lệ.');
    }

    if (!payload || !payload.email) {
      throw new UnauthorizedException('Không thể lấy thông tin email từ tài khoản Google.');
    }

    const googleEmail = payload.email.trim().toLowerCase();
    const googleName = payload.name || 'Người dùng Google';
    const googleAvatar = payload.picture || undefined;

    // Check if user already exists
    const existingUser = await this.usersService.findByEmail(googleEmail);
    if (existingUser) {
      // Sync latest Google avatar if user has none
      if (!existingUser.avatarUrl && googleAvatar) {
        existingUser.avatarUrl = googleAvatar;
        await this.usersService.updateProfile(existingUser.id, { avatarUrl: googleAvatar });
      }
      const accessToken = this.generateToken(existingUser);
      return {
        accessToken,
        user: existingUser,
        requiresOnboarding: false,
      };
    }

    // New Google user: auto-create user and enter app directly
    const dummyPassword = crypto.randomBytes(16).toString('hex');
    const passwordHash = await bcrypt.hash(dummyPassword, 10);

    const newUser = await this.usersService.create({
      fullName: googleName,
      email: googleEmail,
      avatarUrl: googleAvatar,
      passwordHash,
    });

    const accessToken = this.generateToken(newUser);

    return {
      accessToken,
      user: newUser,
      requiresOnboarding: false,
    };
  }

  /**
   * Request OTP for Google Onboarding Phone Verification
   */
  async requestGoogleOnboardingOtp(phone: string, email: string): Promise<GenericResponse> {
    const cleanPhone = this.smsService.normalizePhoneNumber(phone);
    const cleanEmail = email.trim().toLowerCase();

    const existingPhone = await this.usersService.findByPhone(cleanPhone);
    if (existingPhone) {
      throw new ConflictException('Số điện thoại này đã được tài khoản khác sử dụng.');
    }

    // Check daily rate limit: max 5 requests per day (86400s) via Redis
    const dailyLimit = await this.redisService.checkDailyRateLimit(cleanEmail, 5, 86400);
    if (!dailyLimit.allowed) {
      throw new BadRequestException('Bạn đã gửi quá số lần mã OTP cho phép (tối đa 5 lần/ngày). Vui lòng thử lại vào ngày mai.');
    }

    // Cooldown 60s
    const cooldown = await this.redisService.checkCooldown(`otp_cooldown:${cleanEmail}`, 60);
    if (!cooldown.allowed) {
      throw new BadRequestException(`Vui lòng chờ ${cooldown.waitSeconds} giây để gửi lại mã.`);
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    await this.redisService.setOtp('google_phone', cleanPhone, otp, 300);

    // Send to Google user's email
    await this.mailService.sendOtpEmail(cleanEmail, otp, 'GOOGLE_ONBOARDING');

    return {
      success: true,
      message: `Mã xác thực đã được gửi tới email ${cleanEmail}. Vui lòng nhập mã để hoàn tất liên kết số điện thoại.`,
      cooldownSeconds: 60,
    };
  }

  /**
   * Complete Google Onboarding by linking verified Phone
   */
  async completeGoogleOnboarding(input: CompleteGoogleOnboardingInput): Promise<AuthResponse> {
    let decoded: any;
    try {
      decoded = this.jwtService.verify(input.tempToken);
      if (decoded.purpose !== 'GOOGLE_ONBOARDING') {
        throw new Error('Invalid token purpose');
      }
    } catch {
      throw new UnauthorizedException('Phiên đăng nhập Google đã hết hạn. Vui lòng thử lại.');
    }

    const cleanPhone = this.smsService.normalizePhoneNumber(input.phone);
    const isOtpValid = await this.redisService.verifyOtp('google_phone', cleanPhone, input.otp);
    if (!isOtpValid) {
      throw new UnauthorizedException('Mã xác thực OTP không chính xác hoặc đã hết hạn.');
    }

    // Random strong password for OAuth account
    const dummyPassword = crypto.randomBytes(16).toString('hex');
    const passwordHash = await bcrypt.hash(dummyPassword, 10);

    const user = await this.usersService.create({
      phone: cleanPhone,
      email: decoded.email,
      fullName: decoded.fullName,
      avatarUrl: decoded.avatarUrl,
      passwordHash,
    });

    const accessToken = this.generateToken(user);

    return {
      accessToken,
      user,
      requiresOnboarding: false,
    };
  }

  /**
   * Request OTP for Forgot Password
   */
  async requestForgotPasswordOtp(email: string): Promise<GenericResponse> {
    const cleanEmail = email.trim().toLowerCase();
    const user = await this.usersService.findByEmail(cleanEmail);
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản nào gắn với địa chỉ email này.');
    }

    // Check daily rate limit: max 5 requests per day (86400s) via Redis
    const dailyLimit = await this.redisService.checkDailyRateLimit(cleanEmail, 5, 86400);
    if (!dailyLimit.allowed) {
      throw new BadRequestException('Bạn đã gửi quá số lần mã OTP cho phép (tối đa 5 lần/ngày). Vui lòng thử lại vào ngày mai.');
    }

    const cooldown = await this.redisService.checkCooldown(`otp_cooldown:${cleanEmail}`, 60);
    if (!cooldown.allowed) {
      throw new BadRequestException(`Vui lòng chờ ${cooldown.waitSeconds} giây trước khi gửi lại yêu cầu.`);
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    await this.redisService.setOtp('forgot_password', cleanEmail, otp, 300);

    await this.mailService.sendOtpEmail(cleanEmail, otp, 'FORGOT_PASSWORD');

    return {
      success: true,
      message: `Mã xác thực đã được gửi tới email ${cleanEmail}.`,
      cooldownSeconds: 60,
    };
  }

  /**
   * Verify OTP for Forgot Password, returns short-lived resetToken
   */
  async verifyForgotPasswordOtp(email: string, otp: string): Promise<VerifyOtpResponse> {
    const cleanEmail = email.trim().toLowerCase();
    const isOtpValid = await this.redisService.verifyOtp('forgot_password', cleanEmail, otp.trim());
    if (!isOtpValid) {
      throw new UnauthorizedException('Mã xác thực OTP không chính xác hoặc đã hết hạn.');
    }

    const resetToken = this.jwtService.sign(
      { email: cleanEmail, purpose: 'RESET_PASSWORD' },
      { expiresIn: '15m' },
    );

    return {
      success: true,
      resetToken,
      message: 'Xác thực mã OTP thành công. Vui lòng thiết lập mật khẩu mới.',
    };
  }

  /**
   * Reset Password with resetToken or OTP
   */
  async resetPassword(input: ResetPasswordInput): Promise<GenericResponse> {
    let cleanEmail: string;

    if (input.resetToken) {
      try {
        const decoded: any = this.jwtService.verify(input.resetToken);
        if (decoded.purpose !== 'RESET_PASSWORD') {
          throw new Error('Invalid token purpose');
        }
        cleanEmail = decoded.email;
      } catch {
        throw new UnauthorizedException('Phiên đặt lại mật khẩu đã hết hạn. Vui lòng thực hiện lại từ đầu.');
      }
    } else if (input.email && input.otp) {
      cleanEmail = input.email.trim().toLowerCase();
      const isOtpValid = await this.redisService.verifyOtp('forgot_password', cleanEmail, input.otp.trim());
      if (!isOtpValid) {
        throw new UnauthorizedException('Mã xác thực OTP không chính xác hoặc đã hết hạn.');
      }
    } else {
      throw new BadRequestException('Thông tin đặt lại mật khẩu không đầy đủ.');
    }

    if (input.newPassword.length < 8) {
      throw new BadRequestException('Mật khẩu mới phải có tối thiểu 8 ký tự.');
    }

    const user = await this.usersService.findByEmail(cleanEmail);
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản.');
    }

    const newPasswordHash = await bcrypt.hash(input.newPassword, 10);
    await this.usersService.updatePassword(user.id, newPasswordHash);

    return {
      success: true,
      message: 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập ngay bây giờ.',
    };
  }

  /**
   * Request OTP for Phone Verification via SpeedSMS
   */
  async requestPhoneVerificationOtp(userId: string, phone: string): Promise<GenericResponse> {
    const cleanPhone = this.smsService.normalizePhoneNumber(phone);

    // Regex check for VN mobile number: 10 digits starting with 03, 05, 07, 08, 09
    const vnPhoneRegex = /^0(3|5|7|8|9)[0-9]{8}$/;
    if (!vnPhoneRegex.test(cleanPhone)) {
      throw new BadRequestException('Số điện thoại không đúng định dạng di động Việt Nam (gồm 10 số, ví dụ 0912345678).');
    }

    // Check if phone number is already registered to ANOTHER user or already verified for current user
    const existing = await this.usersService.findByPhone(cleanPhone);
    if (existing) {
      if (existing.id !== userId) {
        throw new ConflictException('Số điện thoại này đã được sử dụng bởi một tài khoản khác.');
      }
      if (existing.isPhoneVerified) {
        throw new BadRequestException('Số điện thoại này đã được xác thực cho tài khoản của bạn.');
      }
    }

    // Daily rate limit: max 5 requests per day for this phone number
    const dailyLimit = await this.redisService.checkDailyRateLimit(`phone_otp:${cleanPhone}`, 5, 86400);
    if (!dailyLimit.allowed) {
      throw new BadRequestException('Bạn đã gửi quá số lần mã OTP cho phép (tối đa 5 lần/ngày). Vui lòng thử lại vào ngày mai.');
    }

    // Cooldown check: 60s
    const cooldown = await this.redisService.checkCooldown(`phone_cooldown:${cleanPhone}`, 60);
    if (!cooldown.allowed) {
      throw new BadRequestException(`Vui lòng chờ ${cooldown.waitSeconds} giây trước khi yêu cầu gửi lại mã OTP.`);
    }

    // Generate 6-digit OTP using CSPRNG
    const otp = crypto.randomInt(100000, 1000000).toString();

    // Save to Redis (5 minutes TTL)
    await this.redisService.setOtp('phone_verify', cleanPhone, otp, 300);

    // Send SMS via SpeedSMS
    const sendResult = await this.smsService.sendOtp(cleanPhone, otp);
    if (!sendResult.success) {
      const isProduction = this.configService.get<string>('NODE_ENV') === 'production';
      if (isProduction) {
        await this.redisService.deleteOtp('phone_verify', cleanPhone);
        throw new BadRequestException(sendResult.message || 'Không thể gửi tin nhắn SMS OTP. Vui lòng thử lại sau.');
      }
      return {
        success: true,
        message: sendResult.message || `Mã xác thực OTP: ${otp}`,
        cooldownSeconds: 60,
      };
    }

    return {
      success: true,
      message: `Mã xác thực gồm 6 chữ số đã được gửi qua tin nhắn SMS tới ${cleanPhone}. Mã có hiệu lực trong 5 phút.`,
      cooldownSeconds: 60,
    };
  }

  /**
   * Verify Phone with 6-digit OTP (protected against brute-force and replay races)
   */
  async verifyPhone(userId: string, phone: string, otp: string): Promise<User> {
    const cleanPhone = this.smsService.normalizePhoneNumber(phone);

    if (!otp || otp.trim().length !== 6) {
      throw new BadRequestException('Mã xác thực OTP phải gồm đúng 6 chữ số.');
    }

    // Atomically verify and delete OTP
    const isValid = await this.redisService.verifyOtp('phone_verify', cleanPhone, otp.trim());
    if (!isValid) {
      // Record failed attempt and invalidate challenge if exceeded
      const attempt = await this.redisService.recordFailedOtpAttempt('phone_verify', cleanPhone, 5, 300);
      if (!attempt.allowed) {
        throw new BadRequestException(
          'Bạn đã nhập sai mã OTP quá 5 lần. Mã xác thực đã bị vô hiệu hóa vì lý do bảo mật. Vui lòng yêu cầu mã mới.',
        );
      }
      throw new BadRequestException(
        `Mã xác thực OTP không chính xác hoặc đã hết hạn. Bạn còn ${attempt.remaining} lần thử.`,
      );
    }

    // Reset failed attempts on success
    await this.redisService.resetFailedOtpAttempts('phone_verify', cleanPhone);

    // Ensure phone is not taken by another user in parallel
    const existing = await this.usersService.findByPhone(cleanPhone);
    if (existing && existing.id !== userId) {
      throw new ConflictException('Số điện thoại này đã được liên kết với một tài khoản khác.');
    }

    // Update user profile with verified phone
    const updatedUser = await this.usersService.updateProfile(userId, {
      phone: cleanPhone,
      isPhoneVerified: true,
    });

    return updatedUser;
  }

  private generateToken(user: User): string {
    const payload = {
      sub: user.id,
      phone: user.phone,
      email: user.email,
      role: user.role,
    };
    return this.jwtService.sign(payload);
  }
}
