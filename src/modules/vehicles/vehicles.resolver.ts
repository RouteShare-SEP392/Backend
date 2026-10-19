import { Resolver, Query, Mutation, Args, ResolveField, Parent, ID } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { VehiclesService } from './services/vehicles.service';
import { Vehicle } from './entities/vehicle.entity';
import { VehicleVerification } from './entities/vehicle-verification.entity';
import { CreateVehicleInput } from './dto/create-vehicle.input';
import { SubmitVehicleVerificationInput } from './dto/submit-vehicle-verification.input';
import { AdminReviewVehicleVerificationInput } from './dto/admin-review-vehicle-verification.input';
import { StorageService } from '../../core/storage/storage.service';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../users/enums/user-role.enum';

@Resolver(() => Vehicle)
export class VehiclesResolver {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly storageService: StorageService,
  ) {}

  @Query(() => [Vehicle], {
    description: 'Lấy danh sách các phương tiện đã đăng ký của người dùng hiện tại',
  })
  @UseGuards(GqlJwtGuard)
  async myVehicles(@CurrentUser() user: { userId: string }): Promise<Vehicle[]> {
    return this.vehiclesService.getVehiclesByUserId(user.userId);
  }

  @Mutation(() => Vehicle, {
    description: 'Đăng ký phương tiện di chuyển mới',
  })
  @UseGuards(GqlJwtGuard)
  async createVehicle(
    @CurrentUser() user: { userId: string },
    @Args('input') input: CreateVehicleInput,
  ): Promise<Vehicle> {
    return this.vehiclesService.createVehicle(user.userId, input);
  }

  @ResolveField(() => String, {
    nullable: true,
    description: 'Ảnh phương tiện (kèm SAS token bảo mật)',
  })
  async photoUrl(@Parent() vehicle: Vehicle): Promise<string | null | undefined> {
    if (!vehicle.photoUrl) return null;
    return this.storageService.getReadSasUrl(vehicle.photoUrl, vehicle.driverProfile?.userId, 'VEHICLE_PHOTO');
  }

  @ResolveField(() => [VehicleVerification], { nullable: true })
  verifications(@Parent() vehicle: Vehicle, @CurrentUser() actor: { userId: string; role?: string }) {
    this.storageService.assertPrivateAccess(vehicle.driverProfile?.userId, actor);
    return (vehicle.verifications ?? []).map((doc) => Object.assign(doc, { vehicle }));
  }

  @Mutation(() => VehicleVerification, {
    description: 'Nộp giấy đăng ký xe (Cà-vẹt) để xác thực phương tiện',
  })
  @UseGuards(GqlJwtGuard)
  async submitVehicleVerification(
    @CurrentUser() user: { userId: string },
    @Args('input') input: SubmitVehicleVerificationInput,
  ): Promise<VehicleVerification> {
    return this.vehiclesService.submitVerification(user.userId, input);
  }

  @Mutation(() => Vehicle, {
    description: 'Bật/tắt trạng thái hoạt động của phương tiện',
  })
  @UseGuards(GqlJwtGuard)
  async toggleVehicleActive(
    @CurrentUser() user: { userId: string },
    @Args('vehicleId', { type: () => ID }) vehicleId: string,
  ): Promise<Vehicle> {
    return this.vehiclesService.toggleVehicleActive(user.userId, vehicleId);
  }

  @Query(() => [VehicleVerification], {
    description: 'Dành cho Admin: Lấy danh sách giấy tờ xe đang chờ duyệt',
  })
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async adminPendingVehicleVerifications(): Promise<VehicleVerification[]> {
    return this.vehiclesService.getPendingVerifications();
  }

  @Mutation(() => VehicleVerification, {
    description: 'Dành cho Admin: Phê duyệt hoặc từ chối giấy tờ phương tiện (có kiểm tra đối soát GPLX)',
  })
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async adminReviewVehicleVerification(
    @CurrentUser() admin: { userId: string },
    @Args('input') input: AdminReviewVehicleVerificationInput,
  ): Promise<VehicleVerification> {
    return this.vehiclesService.adminReviewVerification(admin.userId, input);
  }
}

@Resolver(() => VehicleVerification)
export class VehicleVerificationResolver {
  constructor(private readonly storageService: StorageService) {}

  private owner(doc: VehicleVerification, actor: { userId: string; role?: string }): string {
    const ownerId = doc.vehicle?.driverProfile?.userId;
    this.storageService.assertPrivateAccess(ownerId, actor);
    return ownerId!;
  }

  @ResolveField(() => String)
  documentNumber(@Parent() doc: VehicleVerification, @CurrentUser() actor: { userId: string; role?: string }) {
    this.owner(doc, actor);
    return doc.documentNumber;
  }

  @ResolveField(() => String)
  frontPhotoUrl(
    @Parent() doc: VehicleVerification,
    @CurrentUser() actor: { userId: string; role?: string },
  ): Promise<string> {
    return this.storageService.getReadSasUrl(doc.frontPhotoUrl, this.owner(doc, actor), 'VEHICLE_REGISTRATION');
  }

  @ResolveField(() => String, { nullable: true })
  backPhotoUrl(@Parent() doc: VehicleVerification, @CurrentUser() actor: { userId: string; role?: string }) {
    const ownerId = this.owner(doc, actor);
    return doc.backPhotoUrl
      ? this.storageService.getReadSasUrl(doc.backPhotoUrl, ownerId, 'VEHICLE_REGISTRATION')
      : null;
  }
}
