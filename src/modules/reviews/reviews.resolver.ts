import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";
import { UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import {
  DriverReviewsInput,
  ReviewEntryInput,
  ReviewOpportunity,
} from "./dto/review.dto";
import { ReviewsService } from "./services/reviews.service";
@Resolver()
@UseGuards(GqlJwtGuard)
export class ReviewsResolver {
  constructor(private readonly reviews: ReviewsService) {}
  @Mutation(() => Boolean) submitPassengerReview(
    @CurrentUser("id") actor: string,
    @Args("input") input: ReviewEntryInput,
  ) {
    return this.reviews.submitPassenger(actor, input);
  }
  @Mutation(() => Boolean) submitDriverReviews(
    @CurrentUser("id") actor: string,
    @Args("input") input: DriverReviewsInput,
  ) {
    return this.reviews.submitDriver(actor, input.tripId, input.entries);
  }
  @Query(() => [ReviewOpportunity]) myReviewInvitations(
    @CurrentUser("id") actor: string,
  ) {
    return this.reviews.invitations(actor);
  }
  @Query(() => ReviewOpportunity) bookingReviewState(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.reviews.bookingState(actor, id);
  }
  @Query(() => [ReviewOpportunity]) tripReviewCandidates(
    @CurrentUser("id") actor: string,
    @Args("tripId", { type: () => ID }) id: string,
  ) {
    return this.reviews.tripCandidates(actor, id);
  }
  @Mutation(() => Boolean) acknowledgeReviewInvitation(
    @CurrentUser("id") actor: string,
    @Args("invitationId", { type: () => ID }) id: string,
  ) {
    return this.reviews.acknowledge(actor, id);
  }
}
