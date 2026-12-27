import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { AllowLockedAccount } from '../../common/decorators/allow-locked-account.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '../users/enums/user-role.enum';
import {
  AccountLock, AccountLockObligations, EndAccountLockInput, MyAccountLock, RequestAccountLockInput,
} from './dto/account-lock.dto';
import { AccountLockService } from './services/account-lock.service';

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
export class AccountLocksResolver {
  constructor(private readonly locks: AccountLockService) {}

  @Query(() => MyAccountLock, { nullable: true })
  @AllowLockedAccount()
  myAccountLock(@CurrentUser('id') userId: string) {
    return this.locks.mine(userId);
  }

  @Query(() => [AccountLock])
  @Roles(UserRole.ADMIN)
  adminAccountLocks(@Args('userId', { type: () => ID }, ParseUUIDPipe) userId: string) {
    return this.locks.history(userId);
  }

  @Query(() => AccountLockObligations)
  @Roles(UserRole.ADMIN)
  adminAccountLockObligations(@Args('userId', { type: () => ID }, ParseUUIDPipe) userId: string) {
    return this.locks.obligations(userId);
  }

  @Mutation(() => AccountLock)
  @Roles(UserRole.ADMIN)
  adminRequestAccountLock(@CurrentUser('id') adminId: string, @Args('input') input: RequestAccountLockInput) {
    return this.locks.request(adminId, input);
  }

  @Mutation(() => AccountLock)
  @Roles(UserRole.ADMIN)
  adminEndAccountLock(@CurrentUser('id') adminId: string, @Args('input') input: EndAccountLockInput) {
    return this.locks.end(adminId, input);
  }
}
