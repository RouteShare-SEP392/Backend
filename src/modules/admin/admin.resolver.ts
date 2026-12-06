import { DriverVerification } from '../drivers/entities/driver-verification.entity';
import { VehicleVerification } from '../vehicles/entities/vehicle-verification.entity';
import { UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { Args, ID, Int, Query, Resolver } from '@nestjs/graphql';
import { AdminConductPage } from './dto/conduct.dto';
import { AdminConductService } from './services/admin-conduct.service';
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
  constructor(private readonly service: AdminReadService, private readonly conduct: AdminConductService) {}
  @Query(() => AdminConductPage)
  adminConductHistory(@Args('page', { type: () => Int, defaultValue: 1 }) page: number) { return this.conduct.history(page); }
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
