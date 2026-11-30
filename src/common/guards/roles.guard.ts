import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GqlExecutionContext } from '@nestjs/graphql';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { UserStatus } from '../../modules/users/enums/user-status.enum';
import { UserRole } from '../../modules/users/enums/user-role.enum';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const ctx = GqlExecutionContext.create(context);
    const req = ctx.getContext().req;
    const user = req?.user;

    if (!user || !user.role) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này.');
    }

    if (user.role === UserRole.ADMIN &&
        (user.status === UserStatus.SUSPENDED || user.status === UserStatus.DEACTIVATED)) {
      throw new ForbiddenException('Tài khoản quản trị này đang bị khoá.');
    }

    const hasRole = requiredRoles.includes(user.role);
    if (!hasRole) {
      throw new ForbiddenException(
        `Thao tác yêu cầu quyền [${requiredRoles.join(', ')}], nhưng tài khoản của bạn là [${user.role}].`,
      );
    }

    return true;
  }
}
