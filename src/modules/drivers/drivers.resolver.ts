import { Resolver, Query, Mutation, Args, ResolveField, Parent } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { DriversService } from './drivers.service';
import { DriverProfile } from './entities/driver-profile.entity';
import { DriverVerification } from './entities/driver-verification.entity';
import { RegisterDriverProfileInput } from './dto/register-driver-profile.input';
import { SubmitDriverVerificationInput } from './dto/submit-driver-verification.input';
import { AdminReviewDriverVerificationInput } from './dto/admin-review-driver-verification.input';
import { StorageService } from '../../core/storage/storage.service';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../users/enums/user-role.enum';

@Resolver(() => DriverProfile)
export class DriversResolver {
  constructor(private readonly driversService: DriversService) {}

  @Query(() => DriverProfile, {
    nullable: true,
    description: 'Lấy thông tin hồ sơ tài xế của người dùng hiện tại',
  })
  @UseGuards(GqlJwtGuard)
  async myDriverProfile(@CurrentUser() user: { userId: string }): Promise<DriverProfile | null> {
    return this.driversService.getProfileByUserId(user.userId);
  }

  @Mutation(() => DriverProfile, {
    description: 'Đăng ký hoặc cập nhật hồ sơ tài xế ban đầu',
  })
  @UseGuards(GqlJwtGuard)
  async registerDriverProfile(
    @CurrentUser() user: { userId: string },
    @Args('input') input: RegisterDriverProfileInput,
  ): Promise<DriverProfile> {
    return this.driversService.getOrCreateProfile(user.userId, input);
  }

  @Mutation(() => DriverVerification, {
    description: 'Nộp giấy tờ xác thực tài xế (CCCD hoặc Bằng lái xe)',
  })
  @UseGuards(GqlJwtGuard)
  async submitDriverVerification(
    @CurrentUser() user: { userId: string },
    @Args('input') input: SubmitDriverVerificationInput,
  ): Promise<DriverVerification> {
    return this.driversService.submitVerification(user.userId, input);
  }

  @Query(() => [DriverVerification], {
    description: 'Dành cho Admin: Lấy danh sách giấy tờ tài xế đang chờ duyệt',
  })
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async adminPendingDriverVerifications(): Promise<DriverVerification[]> {
    return this.driversService.getPendingVerifications();
  }

  @Mutation(() => DriverVerification, {
    description: 'Dành cho Admin: Phê duyệt hoặc từ chối giấy tờ xác thực tài xế',
  })
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async adminReviewDriverVerification(
    @CurrentUser() admin: { userId: string },
    @Args('input') input: AdminReviewDriverVerificationInput,
  ): Promise<DriverVerification> {
    return this.driversService.adminReviewVerification(admin.userId, input);
  }
}

@Resolver(() => DriverVerification)
export class DriverVerificationResolver {
  constructor(private readonly storageService: StorageService) {}

  @ResolveField(() => String, { description: 'Ảnh mặt trước giấy tờ (kèm SAS token bảo mật)' })
  async frontPhotoUrl(@Parent() doc: DriverVerification): Promise<string> {
    const signed = await this.storageService.getReadSasUrl(doc.frontPhotoUrl);
    return signed || doc.frontPhotoUrl;
  }

  @ResolveField(() => String, { nullable: true, description: 'Ảnh mặt sau giấy tờ (kèm SAS token bảo mật)' })
  async backPhotoUrl(@Parent() doc: DriverVerification): Promise<string | null | undefined> {
    if (!doc.backPhotoUrl) return null;
    return this.storageService.getReadSasUrl(doc.backPhotoUrl);
  }
}

