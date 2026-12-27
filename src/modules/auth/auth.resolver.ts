import { Resolver, Mutation, Query, Args } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { AuthService } from './services/auth.service';
import { SignUpInput } from './dto/sign-up.input';
import { SignInInput } from './dto/sign-in.input';
import { AuthResponse, GenericResponse, VerifyOtpResponse } from './dto/auth-response.dto';
import { ResetPasswordInput, CompleteGoogleOnboardingInput } from './dto/reset-password.input';
import { User } from '../users/entities/user.entity';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { AllowLockedAccount } from '../../common/decorators/allow-locked-account.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@Resolver()
export class AuthResolver {
  constructor(private readonly authService: AuthService) {}

  @Mutation(() => GenericResponse, {
    description: 'Yêu cầu gửi mã OTP xác thực email khi đăng ký tài khoản',
  })
  async requestRegisterOtp(
    @Args('email') email: string,
    @Args('phone', { nullable: true }) phone?: string,
  ): Promise<GenericResponse> {
    return this.authService.requestRegisterOtp(email, phone);
  }

  @Mutation(() => AuthResponse, {
    description: 'Hoàn tất đăng ký tài khoản với mã xác thực OTP',
  })
  async signUp(@Args('input') input: SignUpInput): Promise<AuthResponse> {
    return this.authService.signUp(input);
  }

  @Mutation(() => AuthResponse, {
    description: 'Đăng nhập bằng Email hoặc Số điện thoại và Mật khẩu',
  })
  async signIn(@Args('input') input: SignInInput): Promise<AuthResponse> {
    return this.authService.signIn(input);
  }

  @Mutation(() => AuthResponse, {
    description: 'Đăng nhập với Google ID Token',
  })
  async loginWithGoogle(@Args('idToken') idToken: string): Promise<AuthResponse> {
    return this.authService.loginWithGoogle(idToken);
  }

  @Mutation(() => GenericResponse, {
    description: 'Yêu cầu gửi OTP số điện thoại cho tài khoản Google đăng nhập lần đầu',
  })
  async requestGoogleOnboardingOtp(
    @Args('phone') phone: string,
    @Args('email') email: string,
  ): Promise<GenericResponse> {
    return this.authService.requestGoogleOnboardingOtp(phone, email);
  }

  @Mutation(() => AuthResponse, {
    description: 'Hoàn tất liên kết số điện thoại cho tài khoản Google',
  })
  async completeGoogleOnboarding(
    @Args('input') input: CompleteGoogleOnboardingInput,
  ): Promise<AuthResponse> {
    return this.authService.completeGoogleOnboarding(input);
  }

  @Mutation(() => GenericResponse, {
    description: 'Yêu cầu gửi mã OTP để đặt lại mật khẩu',
  })
  async requestForgotPasswordOtp(@Args('email') email: string): Promise<GenericResponse> {
    return this.authService.requestForgotPasswordOtp(email);
  }

  @Mutation(() => VerifyOtpResponse, {
    description: 'Xác thực mã OTP trước khi cho phép đặt mật khẩu mới',
  })
  async verifyForgotPasswordOtp(
    @Args('email') email: string,
    @Args('otp') otp: string,
  ): Promise<VerifyOtpResponse> {
    return this.authService.verifyForgotPasswordOtp(email, otp);
  }

  @Mutation(() => GenericResponse, {
    description: 'Xác thực và đặt lại mật khẩu mới',
  })
  async resetPassword(@Args('input') input: ResetPasswordInput): Promise<GenericResponse> {
    return this.authService.resetPassword(input);
  }

  @Mutation(() => GenericResponse, {
    description: 'Yêu cầu gửi mã OTP SMS xác thực số điện thoại qua SpeedSMS',
  })
  @UseGuards(GqlJwtGuard)
  async requestPhoneVerificationOtp(
    @CurrentUser() user: User,
    @Args('phone') phone: string,
  ): Promise<GenericResponse> {
    return this.authService.requestPhoneVerificationOtp(user.id, phone);
  }

  @Mutation(() => User, {
    description: 'Xác thực mã OTP SMS và liên kết số điện thoại chính chủ',
  })
  @UseGuards(GqlJwtGuard)
  async verifyPhone(
    @CurrentUser() user: User,
    @Args('phone') phone: string,
    @Args('otp') otp: string,
  ): Promise<User> {
    return this.authService.verifyPhone(user.id, phone, otp);
  }

  @Query(() => User, {
    description: 'Lấy thông tin tài khoản đang đăng nhập',
  })
  @AllowLockedAccount()
  @UseGuards(GqlJwtGuard)
  async me(@CurrentUser() user: User): Promise<User> {
    return user;
  }
}
