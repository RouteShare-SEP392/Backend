import { ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { GqlExecutionContext } from '@nestjs/graphql';
import { Reflector } from '@nestjs/core';
import { ALLOW_LOCKED_ACCOUNT_KEY } from '../decorators/allow-locked-account.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ACCOUNT_LOCKED } from '../../modules/account-locks/account-lock-gate';
import { UserStatus } from '../../modules/users/enums/user-status.enum';

@Injectable()
export class GqlJwtGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const authenticated = await (super.canActivate(context) as Promise<boolean>);
    if (this.getRequest(context)?.user?.status === UserStatus.SUSPENDED &&
        !this.reflector.getAllAndOverride<boolean>(ALLOW_LOCKED_ACCOUNT_KEY, [
          context.getHandler(),
          context.getClass(),
        ])) {
      throw Object.assign(new ForbiddenException('Tài khoản đã bị khoá.'), { code: ACCOUNT_LOCKED });
    }
    return authenticated;
  }

  getRequest(context: ExecutionContext) {
    const ctx = GqlExecutionContext.create(context);
    return ctx.getContext().req;
  }
}
