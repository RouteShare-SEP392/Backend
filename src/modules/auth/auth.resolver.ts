import { Resolver, Mutation, Query, Args } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { SignUpInput } from './dto/sign-up.input';
import { SignInInput } from './dto/sign-in.input';
import { AuthResponse } from './dto/auth-response.dto';
import { User } from '../users/entities/user.entity';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@Resolver()
export class AuthResolver {
  constructor(private readonly authService: AuthService) {}

  @Mutation(() => AuthResponse, { description: 'Đăng ký tài khoản mới (Hành khách hoặc Tài xế)' })
  async signUp(@Args('input') input: SignUpInput): Promise<AuthResponse> {
    return this.authService.signUp(input);
  }

  @Mutation(() => AuthResponse, { description: 'Đăng nhập bằng số điện thoại/email và mật khẩu' })
  async signIn(@Args('input') input: SignInInput): Promise<AuthResponse> {
    return this.authService.signIn(input);
  }

  @Query(() => User, { description: 'Lấy thông tin tài khoản hiện tại từ JWT' })
  @UseGuards(GqlJwtGuard)
  async me(@CurrentUser() user: User): Promise<User> {
    return user;
  }
}
