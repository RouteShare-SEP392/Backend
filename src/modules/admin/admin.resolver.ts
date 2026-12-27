import { DriverVerification } from '../drivers/entities/driver-verification.entity';
import { VehicleVerification } from '../vehicles/entities/vehicle-verification.entity';
import { UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { Args, ID, Int, Query, Resolver } from '@nestjs/graphql';
import { AdminConductPage, AdminConductTripMatch } from './dto/conduct.dto';
import { AdminConductService } from './services/admin-conduct.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AdminWorkKind, AdminWorkQueue } from './dto/work-queue.dto';
import { AdminOverview } from './dto/overview.dto';
import { AdminOverviewService } from './services/admin-overview.service';
import { AdminWorkQueueService } from './services/admin-work-queue.service';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../users/enums/user-role.enum';
import { User } from '../users/entities/user.entity';
import { Trip } from '../trips/entities/trip.entity';
import { Vehicle } from '../vehicles/entities/vehicle.entity';
import { AdminVehiclePage, AdminVehicleReviewPage, AdminVehiclesInput } from './dto/admin.dto';
import { AdminReadService } from './services/admin-read.service';
import { AdminDashboardStats, AdminJourneyBookingPage, AdminDriverVerificationInput, AdminDriverVerificationPage, AdminVehicleVerificationPage, AdminVerificationCounts, AdminOperationalFilter, AdminOperationalPage, AdminPageInput, AdminTripPage, AdminTripsInput, AdminUserPage, AdminUsersInput } from './dto/admin.dto';

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminResolver {
  constructor(private readonly service: AdminReadService, private readonly conduct: AdminConductService,
    private readonly work: AdminWorkQueueService, private readonly overview: AdminOverviewService) {}

  @Query(() => AdminOverview, { description: 'Chỉ số hoạt động trong kỳ so với kỳ liền trước, theo ngày Việt Nam' })
  adminOverview(@Args('days', { type: () => Int, defaultValue: 30 }) days: number) { return this.overview.read(days); }

  @Query(() => AdminWorkQueue, { description: 'Việc đang chờ quản trị viên xử lý, việc khẩn và chờ lâu xếp trước' })
  adminWorkQueue(
    @CurrentUser('id') actor: string,
    @Args('kind', { type: () => AdminWorkKind, nullable: true }) kind?: AdminWorkKind,
    @Args('page', { type: () => Int, defaultValue: 1 }) page = 1,
  ) { return this.work.list(actor, kind, page); }

  @Query(() => AdminConductPage)
  adminConductHistory(@Args('page', { type: () => Int, defaultValue: 1 }) page: number) { return this.conduct.history(page); }
  @Query(() => [AdminConductTripMatch], { description: 'Tìm chuyến theo mã đặt chỗ, tên hoặc số điện thoại của tài xế hay hành khách' })
  adminConductTrips(@Args('search') search: string) { return this.conduct.findTrips(search); }
  @Query(() => AdminVerificationCounts)
  adminVerificationCounts() { return this.service.verificationCounts(); }

  @Query(() => AdminDriverVerificationPage)
  adminDriverVerificationQueue(@Args('input') input: AdminDriverVerificationInput) {
    return this.service.driverVerificationQueue(input);
  }

  @Query(() => AdminVehicleVerificationPage)
  adminVehicleVerificationQueue(@Args('input') input: AdminPageInput) {
    return this.service.vehicleVerificationQueue(input);
  }

  @Query(() => DriverVerification)
  adminDriverVerification(@Args('id', { type: () => ID }, ParseUUIDPipe) id: string) {
    return this.service.driverVerification(id);
  }

  @Query(() => VehicleVerification)
  adminVehicleVerification(@Args('id', { type: () => ID }, ParseUUIDPipe) id: string) {
    return this.service.vehicleVerification(id);
  }

  @Query(() => AdminDashboardStats)
  adminDashboardStats() { return this.service.dashboard(); }
  @Query(() => AdminUserPage)
  adminUsers(@Args('input', { nullable: true }) input?: AdminUsersInput) { return this.service.users(input ?? new AdminUsersInput()); }
  @Query(() => User)
  adminUser(@Args('id', { type: () => ID }, ParseUUIDPipe) id: string) { return this.service.user(id); }
  @Query(() => AdminTripPage)
  adminTrips(@Args('input', { nullable: true }) input?: AdminTripsInput) { return this.service.trips(input ?? new AdminTripsInput()); }
  @Query(() => Trip)
  adminTrip(@Args('id', { type: () => ID }, ParseUUIDPipe) id: string) { return this.service.trip(id); }
  @Query(() => String, { nullable: true })
  adminTripExpiryReason(@Args('id', { type: () => ID }, ParseUUIDPipe) id: string) {
    return this.service.tripExpiryReason(id);
  }
  @Query(() => AdminVehiclePage)
  adminVehicles(@Args('input') input: AdminVehiclesInput) { return this.service.vehicles(input); }
  @Query(() => Vehicle)
  adminVehicle(@Args('id', { type: () => ID }, ParseUUIDPipe) id: string) { return this.service.vehicle(id); }
  @Query(() => AdminVehicleReviewPage)
  adminVehicleReviews(
    @Args('vehicleId', { type: () => ID }, ParseUUIDPipe) vehicleId: string,
    @Args('input') input: AdminPageInput,
  ) { return this.service.vehicleReviews(vehicleId, input); }
  @Query(() => AdminJourneyBookingPage)
  adminJourneyBookings(
    @Args('tripId', { type: () => ID }, ParseUUIDPipe) tripId: string,
    @Args('input') input: AdminPageInput,
  ) { return this.service.journeyBookings(tripId, input); }
  @Query(() => AdminOperationalPage)
  adminOperationalRecords(
    @Args('section') section: string,
    @Args('input', { nullable: true }) input?: AdminPageInput,
    @Args('filter', { nullable: true }) filter?: AdminOperationalFilter,
  ) { return this.service.records(section, input ?? new AdminPageInput(), filter); }
}
