import { Resolver, Query, ResolveField, Parent } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { UsersService } from './users.service';
import { User } from './entities/user.entity';
import { DriverProfile } from '../drivers/entities/driver-profile.entity';
import { DriversService } from '../drivers/drivers.service';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { VerificationStatus } from '../../common/enums/verification-status.enum';

@Resolver(() => User)
export class UsersResolver {
  constructor(
    private readonly usersService: UsersService,
    private readonly driversService: DriversService,
  ) {}

  @Query(() => User, { description: 'Lấy thông tin tài khoản người dùng hiện tại' })
  @UseGuards(GqlJwtGuard)
  async me(@CurrentUser() user: { userId: string }): Promise<User | null> {
    return this.usersService.findById(user.userId);
  }

  @ResolveField(() => DriverProfile, { nullable: true })
  async driverProfile(@Parent() user: User): Promise<DriverProfile | null> {
    return this.driversService.getProfileByUserId(user.id);
  }

  @ResolveField(() => Boolean, { description: 'Tài xế đã hoàn tất KYC và sẵn sàng hoạt động' })
  async isDriverApproved(@Parent() user: User): Promise<boolean> {
    const profile = await this.driversService.getProfileByUserId(user.id);
    return profile?.verificationStatus === VerificationStatus.APPROVED;
  }
}
