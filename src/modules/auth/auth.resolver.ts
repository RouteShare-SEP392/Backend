import { Resolver, Mutation, Query, Args, Context } from '@nestjs/graphql';
import { UseGuards, UnauthorizedException } from '@nestjs/common';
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

  @Mutation(() => AuthResponse)
  async signUp(@Args('input') input: SignUpInput): Promise<AuthResponse> {
    return this.authService.signUp(input);
  }

  @Mutation(() => AuthResponse)
  async signIn(@Args('input') input: SignInInput): Promise<AuthResponse> {
    return this.authService.signIn(input);
  }

  @Mutation(() => User)
  async syncCurrentUser(
    @Context() context: any,
    @Args('token', { nullable: true }) tokenArg?: string,
    @Args('password', { nullable: true }) password?: string,
  ): Promise<User> {
    const req = context.req;
    const authHeader = req?.headers?.authorization || '';
    const token = tokenArg || authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      throw new UnauthorizedException('Thiếu Authorization Bearer token từ Clerk.');
    }
    return this.authService.syncClerkUser(token, password);
  }

  @Query(() => User)
  @UseGuards(GqlJwtGuard)
  async me(@CurrentUser() user: User): Promise<User> {
    return user;
  }
}
