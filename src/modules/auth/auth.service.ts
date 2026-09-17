import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { createClerkClient, verifyToken } from '@clerk/backend';
import { UsersService } from '../users/users.service';
import { User } from '../users/entities/user.entity';
import { SignUpInput } from './dto/sign-up.input';
import { SignInInput } from './dto/sign-in.input';
import { AuthResponse } from './dto/auth-response.dto';

@Injectable()
export class AuthService {
  private clerkClient: ReturnType<typeof createClerkClient> | null = null;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    const secretKey = this.configService.get<string>('CLERK_SECRET_KEY');
    const publishableKey = this.configService.get<string>('CLERK_PUBLISHABLE_KEY');
    if (secretKey) {
      this.clerkClient = createClerkClient({
        secretKey,
        publishableKey,
      });
    }
  }

  async syncClerkUser(token: string, password?: string): Promise<User> {
    const secretKey = this.configService.get<string>('CLERK_SECRET_KEY');
    if (!secretKey || !this.clerkClient) {
      throw new UnauthorizedException('Chưa cấu hình CLERK_SECRET_KEY trên backend server.');
    }

    try {
      // 1. Zero-Trust verification of the Clerk session token
      const verifiedToken = await verifyToken(token, {
        secretKey,
      });

      const clerkUserId = verifiedToken.sub;
      if (!clerkUserId) {
        throw new UnauthorizedException('Token Clerk không hợp lệ (thiếu sub).');
      }

      // 2. Fetch authentic user details from Clerk API
      const clerkUser = await this.clerkClient.users.getUser(clerkUserId);
      const email = clerkUser.emailAddresses?.[0]?.emailAddress;
      const phoneNumber = clerkUser.phoneNumbers?.[0]?.phoneNumber;

      // Extract Google OAuth account if linked
      const googleAccount: any = clerkUser.externalAccounts?.find(
        (acc: any) =>
          acc.provider === 'google' ||
          acc.provider === 'oauth_google' ||
          acc.verification?.strategy === 'oauth_google',
      );

      // Name resolution priority: Clerk name -> Google account name -> Metadata -> Username -> Formatted email
      const formatNameFromEmail = (emailStr?: string): string => {
        if (!emailStr) return 'Người dùng RouteShare';
        const namePart = emailStr.split('@')[0].replace(/[._-]/g, ' ');
        return (
          namePart
            .split(' ')
            .filter(Boolean)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ') || 'Người dùng RouteShare'
        );
      };

      const metadata = {
        ...(clerkUser.publicMetadata || {}),
        ...(clerkUser.unsafeMetadata || {}),
      } as Record<string, any>;

      const fullName =
        [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ') ||
        [googleAccount?.firstName, googleAccount?.lastName].filter(Boolean).join(' ') ||
        metadata.fullName ||
        clerkUser.username ||
        formatNameFromEmail(email);

      // Only assign avatarUrl if user actually has a real photo (uploaded or from Google OAuth)
      const hasRealImage = Boolean(clerkUser.hasImage);
      const avatarUrl = hasRealImage
        ? googleAccount?.avatarUrl || clerkUser.imageUrl || undefined
        : undefined;

      // Extract gender, bio, dateOfBirth from metadata if provided
      const gender = metadata.gender || undefined;
      const bio = metadata.bio || undefined;
      let dateOfBirth: Date | undefined;
      if (metadata.dateOfBirth) {
        const parsedDate = new Date(metadata.dateOfBirth);
        if (!isNaN(parsedDate.getTime())) {
          dateOfBirth = parsedDate;
        }
      }

      // 3. Optional password hash if provided (e.g. from password reset or signup)
      let passwordHash: string | undefined;
      if (password && password.trim().length >= 8) {
        passwordHash = await this.hashPassword(password.trim());
      }

      // 4. Upsert into database
      return await this.usersService.upsertClerkUser({
        clerkId: clerkUserId,
        email,
        fullName,
        avatarUrl,
        shouldClearAvatar: !hasRealImage,
        phoneNumber,
        passwordHash,
        gender,
        dateOfBirth,
        bio,
      });
    } catch (error: any) {
      console.error('[Clerk Sync Error]:', error);
      throw new UnauthorizedException('Xác thực Clerk thất bại hoặc token đã hết hạn.');
    }
  }

  async hashPassword(password: string): Promise<string> {
    const saltRounds = 10;
    return bcrypt.hash(password, saltRounds);
  }

  async validateLocalUser(emailOrPhone: string, pass: string): Promise<User | null> {
    const user = await this.usersService.findByEmailOrPhone(emailOrPhone);
    if (!user) {
      return null;
    }

    if (!user.passwordHash) {
      throw new UnauthorizedException(
        'Email này đã được đăng ký bằng tài khoản Google. Vui lòng đăng nhập bằng Google.',
      );
    }

    const isMatch = await bcrypt.compare(pass, user.passwordHash);
    if (!isMatch) {
      return null;
    }

    return user;
  }

  async signUp(input: SignUpInput): Promise<AuthResponse> {
    const passwordHash = await this.hashPassword(input.password);

    const user = await this.usersService.create({
      phoneNumber: input.phoneNumber,
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      role: input.role,
    });

    const accessToken = this.generateToken(user);

    return {
      accessToken,
      user,
    };
  }

  async signIn(input: SignInInput): Promise<AuthResponse> {
    const user = await this.validateLocalUser(input.emailOrPhone, input.password);
    if (!user) {
      throw new UnauthorizedException('Số điện thoại/email hoặc mật khẩu không chính xác.');
    }

    const accessToken = this.generateToken(user);

    return {
      accessToken,
      user,
    };
  }

  generateToken(user: User): string {
    const payload = {
      sub: user.id,
      role: user.role,
      phoneNumber: user.phoneNumber,
    };
    return this.jwtService.sign(payload);
  }
}
