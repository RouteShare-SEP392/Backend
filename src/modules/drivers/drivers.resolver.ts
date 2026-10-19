import { Resolver, Query, Mutation, Args, ResolveField, Parent } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { DriversService } from './services/drivers.service';
import { DriverProfile } from './entities/driver-profile.entity';
import { Vehicle } from '../vehicles/entities/vehicle.entity';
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
  constructor(
    private readonly driversService: DriversService,
    private readonly storageService: StorageService,
  ) {}

  @ResolveField(() => [DriverVerification], { nullable: true })
  verifications(@Parent() profile: DriverProfile, @CurrentUser() actor: { userId: string; role?: string }) {
    this.storageService.assertPrivateAccess(profile.userId, actor);
    return (profile.verifications ?? []).map((doc) => Object.assign(doc, { driverProfile: profile }));
  }

  @ResolveField(() => [Vehicle], { nullable: true })
  vehicles(@Parent() profile: DriverProfile) {
    return (profile.vehicles ?? []).map((vehicle) => Object.assign(vehicle, { driverProfile: profile }));
  }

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

  private owner(doc: DriverVerification, actor: { userId: string; role?: string }): string {
    const ownerId = doc.driverProfile?.userId;
    this.storageService.assertPrivateAccess(ownerId, actor);
    return ownerId!;
  }

  @ResolveField(() => String)
  documentNumber(@Parent() doc: DriverVerification, @CurrentUser() actor: { userId: string; role?: string }) {
    this.owner(doc, actor);
    return doc.documentNumber;
  }

  @ResolveField(() => String)
  frontPhotoUrl(
    @Parent() doc: DriverVerification,
    @CurrentUser() actor: { userId: string; role?: string },
  ): Promise<string> {
    return this.storageService.getReadSasUrl(doc.frontPhotoUrl, this.owner(doc, actor), doc.type);
  }

  @ResolveField(() => String, { nullable: true })
  backPhotoUrl(@Parent() doc: DriverVerification, @CurrentUser() actor: { userId: string; role?: string }) {
    const ownerId = this.owner(doc, actor);
    return doc.backPhotoUrl ? this.storageService.getReadSasUrl(doc.backPhotoUrl, ownerId, doc.type) : null;
  }
}
