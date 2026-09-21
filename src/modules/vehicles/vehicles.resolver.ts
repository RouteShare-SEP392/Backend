import { Resolver, Query, Mutation, Args, ID } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { VehiclesService } from './vehicles.service';
import { Vehicle } from './entities/vehicle.entity';
import { VehicleVerification } from './entities/vehicle-verification.entity';
import { CreateVehicleInput } from './dto/create-vehicle.input';
import { SubmitVehicleVerificationInput } from './dto/submit-vehicle-verification.input';
import { AdminReviewVehicleVerificationInput } from './dto/admin-review-vehicle-verification.input';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../users/enums/user-role.enum';

@Resolver(() => Vehicle)
export class VehiclesResolver {
  constructor(private readonly vehiclesService: VehiclesService) {}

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
