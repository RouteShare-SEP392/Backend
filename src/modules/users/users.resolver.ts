import {
  Resolver,
  Query,
  Mutation,
  Args,
  ResolveField,
  Parent,
  Context,
  Int,
} from '@nestjs/graphql';
import {
  UserReviewCountsService,
  ReviewCountsContext,
} from './services/user-review-counts.service';
import { UseGuards } from '@nestjs/common';
import { UsersService } from './services/users.service';
import { User } from './entities/user.entity';
import { DriverProfile } from '../drivers/entities/driver-profile.entity';
import { DriversService } from '../drivers/services/drivers.service';
import { StorageService } from '../../core/storage/storage.service';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AllowLockedAccount } from '../../common/decorators/allow-locked-account.decorator';
import { VerificationStatus } from '../../common/enums/verification-status.enum';
import { UpdateProfileInput } from './dto/update-profile.input';

@Resolver(() => User)
export class UsersResolver {
  constructor(
    private readonly usersService: UsersService,
    private readonly driversService: DriversService,
    private readonly storageService: StorageService,
    private readonly reviewCounts: UserReviewCountsService,
  ) {}

  @ResolveField(() => Int)
  async totalRidesAsDriver(
    @Parent() user: User,
    @Context() context: ReviewCountsContext,
  ): Promise<number> {
    const load = (context.userReviewCounts ??= this.reviewCounts.createLoader());
    return (await load(user.id)).completedTrips;
  }

  @ResolveField(() => Int)
  async reviewCountAsDriver(
    @Parent() user: User,
    @Context() context: ReviewCountsContext,
  ): Promise<number> {
    const load = (context.userReviewCounts ??=
      this.reviewCounts.createLoader());
    return (await load(user.id)).driver;
  }

  @ResolveField(() => Int)
  async reviewCountAsPassenger(
    @Parent() user: User,
    @Context() context: ReviewCountsContext,
  ): Promise<number> {
    const load = (context.userReviewCounts ??=
      this.reviewCounts.createLoader());
    return (await load(user.id)).passenger;
  }

  @Query(() => User, {
    description: 'Lấy thông tin tài khoản người dùng hiện tại',
  })
  @AllowLockedAccount()
  @UseGuards(GqlJwtGuard)
  async me(@CurrentUser() user: { userId: string }): Promise<User | null> {
    return this.usersService.findById(user.userId);
  }

  @Mutation(() => User, {
    description: 'Cập nhật thông tin cá nhân và ảnh đại diện',
  })
  @UseGuards(GqlJwtGuard)
  async updateProfile(
    @CurrentUser() user: { userId: string },
    @Args('input') input: UpdateProfileInput,
  ): Promise<User> {
    return this.usersService.updateProfile(user.userId, input);
  }

  @ResolveField(() => String, {
    nullable: true,
    description: 'Đường dẫn ảnh đại diện (kèm SAS token bảo mật)',
  })
  async avatarUrl(@Parent() user: User): Promise<string | null | undefined> {
    if (!user.avatarUrl) return null;
    if (this.storageService.isGoogleAvatar(user.avatarUrl)) return user.avatarUrl;
    try {
      return await this.storageService.getReadSasUrl(user.avatarUrl, user.id, 'AVATAR');
    } catch {
      // Do not fail sign-in / me when legacy or external avatar keys are stored.
      return null;
    }
  }

  @ResolveField(() => DriverProfile, { nullable: true })
  async driverProfile(@Parent() user: User): Promise<DriverProfile | null> {
    return this.driversService.getProfileByUserId(user.id);
  }

  @ResolveField(() => Boolean, {
    description: 'Tài xế đã hoàn tất KYC và sẵn sàng hoạt động',
  })
  async isDriverApproved(@Parent() user: User): Promise<boolean> {
    const profile = await this.driversService.getProfileByUserId(user.id);
    return profile?.verificationStatus === VerificationStatus.APPROVED;
  }
}
