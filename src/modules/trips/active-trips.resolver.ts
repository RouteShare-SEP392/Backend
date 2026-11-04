import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";
import { UseGuards } from "@nestjs/common";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Trip } from "./entities/trip.entity";
import { ActiveTripView, DriverPositionInput } from "./dto/active-trip.dto";
import { TripOperationService } from "./services/active/trip-operation.service";
import { TripPositionService } from "./services/active/trip-position.service";
import { ActiveTripQueryService } from "./services/active/active-trip-query.service";
@Resolver()
@UseGuards(GqlJwtGuard)
export class ActiveTripsResolver {
  constructor(
    private readonly operations: TripOperationService,
    private readonly positions: TripPositionService,
    private readonly views: ActiveTripQueryService,
  ) {}
  @Mutation(() => Trip) startTrip(
    @CurrentUser("id") userId: string,
    @Args("tripId", { type: () => ID }) tripId: string,
  ) {
    return this.operations.start(userId, tripId);
  }
  @Mutation(() => String) updateTripPosition(
    @CurrentUser("id") userId: string,
    @Args("tripId", { type: () => ID }) tripId: string,
    @Args("input") input: DriverPositionInput,
  ) {
    return this.positions.publish(userId, tripId, input);
  }
  @Query(() => ActiveTripView) activeTrip(
    @CurrentUser("id") userId: string,
    @Args("tripId", { type: () => ID }) tripId: string,
    @Args("bookingId", { type: () => ID, nullable: true }) bookingId?: string,
  ) {
    return this.views.getView(userId, tripId, bookingId);
  }
  @Query(() => [ActiveTripView]) myActiveTrips(
    @CurrentUser("id") userId: string,
  ) {
    return this.views.myActiveTrips(userId);
  }
}
