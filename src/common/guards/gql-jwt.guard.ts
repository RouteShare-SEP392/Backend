import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { GqlExecutionContext } from '@nestjs/graphql';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { createClerkClient, verifyToken } from '@clerk/backend';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { UsersService } from '../../modules/users/users.service';

@Injectable()
export class GqlJwtGuard extends AuthGuard('jwt') {
  private clerkClient: ReturnType<typeof createClerkClient> | null = null;

  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
  ) {
    super();
    const secretKey = this.configService.get<string>('CLERK_SECRET_KEY');
    const publishableKey = this.configService.get<string>('CLERK_PUBLISHABLE_KEY');
    if (secretKey) {
      this.clerkClient = createClerkClient({
        secretKey,
        publishableKey,
      });
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const ctx = GqlExecutionContext.create(context);
    const req = ctx.getContext().req;
    const authHeader: string | undefined = req?.headers?.authorization;

    // 1. Try Clerk Bearer Token verification first
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const secretKey = this.configService.get<string>('CLERK_SECRET_KEY');

      if (secretKey && token) {
        try {
          const verifiedToken = await verifyToken(token, { secretKey });
          if (verifiedToken?.sub) {
            let user = await this.usersService.findByClerkId(verifiedToken.sub);

            // If user is verified in Clerk but not yet in PostgreSQL, sync them on-the-fly
            if (!user && this.clerkClient) {
              const clerkUser = await this.clerkClient.users.getUser(verifiedToken.sub);
              const email = clerkUser.emailAddresses?.[0]?.emailAddress;
              const phoneNumber = clerkUser.phoneNumbers?.[0]?.phoneNumber;
              const fullName =
                [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ') ||
                clerkUser.username ||
                email?.split('@')[0] ||
                'Người dùng RouteShare';
              const avatarUrl = clerkUser.imageUrl;

              user = await this.usersService.upsertClerkUser({
                clerkId: verifiedToken.sub,
                email,
                fullName,
                avatarUrl,
                phoneNumber,
              });
            }

            if (user) {
              req.user = user;
              return true;
            }
          }
        } catch {
          // Not a valid Clerk token, fall through to local Passport JWT strategy
        }
      }
    }

    // 2. Fall back to internal NestJS Passport JWT strategy (for local signIn/signUp tokens)
    return (await super.canActivate(context)) as boolean;
  }

  getRequest(context: ExecutionContext) {
    const ctx = GqlExecutionContext.create(context);
    return ctx.getContext().req;
  }
}
