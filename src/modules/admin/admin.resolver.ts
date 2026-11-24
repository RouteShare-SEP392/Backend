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
import { AdminReadService } from './services/admin-read.service';
import { AdminDashboardStats, AdminOperationalPage, AdminPageInput, AdminTripPage, AdminTripsInput, AdminUserPage, AdminUsersInput } from './dto/admin.dto';

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminResolver {
  constructor(private readonly service: AdminReadService, private readonly conduct: AdminConductService) {}
  @Query(() => AdminConductPage)
  adminConductHistory(@Args('page', { type: () => Int, defaultValue: 1 }) page: number) { return this.conduct.history(page); }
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
  @Query(() => AdminOperationalPage)
  adminOperationalRecords(@Args('section') section: string, @Args('input', { nullable: true }) input?: AdminPageInput) { return this.service.records(section, input ?? new AdminPageInput()); }
}
