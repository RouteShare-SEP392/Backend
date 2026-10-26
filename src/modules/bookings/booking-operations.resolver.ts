import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";
import { UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { BookingOperationService } from "./services/booking-operation.service";
import { TripJourneyOperationService } from "../trips/services/trip-journey-operation.service";
@Resolver()
@UseGuards(GqlJwtGuard)
export class BookingOperationsResolver {
  constructor(
    private readonly operations: BookingOperationService,
    private readonly journey: TripJourneyOperationService,
  ) {}
  @Query(() => String) boardingCode(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.operations.getCode(actor, id);
  }
  @Mutation(() => Boolean) arriveAtPickup(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.operations.arrive(actor, id);
  }
  @Mutation(() => Boolean) boardBooking(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
    @Args("code") code: string,
  ) {
    return this.operations.board(actor, id, code);
  }
  @Mutation(() => Boolean) alightBooking(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.operations.alight(actor, id);
  }
  @Mutation(() => Boolean) reportPassengerAbsence(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
    @Args("explanation", { type: () => String, nullable: true })
    explanation?: string,
  ) {
    return this.operations.reportAbsence(actor, id, explanation);
  }
  @Mutation(() => Boolean) arriveAtRest(
    @CurrentUser("id") actor: string,
    @Args("tripId", { type: () => ID }) trip: string,
    @Args("stopId", { type: () => ID }) stop: string,
  ) {
    return this.journey.rest(actor, trip, stop, false);
  }
  @Mutation(() => Boolean) departRest(
    @CurrentUser("id") actor: string,
    @Args("tripId", { type: () => ID }) trip: string,
    @Args("stopId", { type: () => ID }) stop: string,
  ) {
    return this.journey.rest(actor, trip, stop, true);
  }
  @Mutation(() => Boolean) completeTrip(
    @CurrentUser("id") actor: string,
    @Args("tripId", { type: () => ID }) trip: string,
  ) {
    return this.journey.complete(actor, trip);
  }
}
