import { Args, ID, Int, Mutation, Query, Resolver } from "@nestjs/graphql";
import { ReviewHistoryPage } from "./dto/review-history.dto";
import { ReviewHistoryService } from "./services/review-history.service";
import { BadRequestException, ParseUUIDPipe, UseGuards } from "@nestjs/common";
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
  constructor(
    private readonly reviews: ReviewsService,
    private readonly history: ReviewHistoryService,
  ) {}
  @Query(() => ReviewHistoryPage)
  myReviews(
    @CurrentUser("id") actor: string,
    @Args("first", { type: () => Int, defaultValue: 20 }) first: number,
    @Args("after", { nullable: true }) after?: string,
    @Args("bookingId", { type: () => ID, nullable: true }) bookingId?: string,
  ) {
    return this.history.list(actor, first, after, bookingId);
  }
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
    @Args("bookingId", { type: () => ID, nullable: true }, new ParseUUIDPipe({ optional: true, exceptionFactory: () => new BadRequestException('Thông tin đặt chỗ không hợp lệ.') })) bookingId?: string,
  ) {
    return this.reviews.invitations(actor, bookingId);
  }
  @Query(() => ReviewOpportunity) bookingReviewState(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }, new ParseUUIDPipe({ exceptionFactory: () => new BadRequestException('Thông tin đặt chỗ không hợp lệ.') })) id: string,
  ) {
    return this.reviews.bookingState(actor, id);
  }
  @Query(() => [ReviewOpportunity]) tripReviewCandidates(
    @CurrentUser("id") actor: string,
    @Args("tripId", { type: () => ID }, new ParseUUIDPipe({ exceptionFactory: () => new BadRequestException('Thông tin chuyến không hợp lệ.') })) id: string,
  ) {
    return this.reviews.tripCandidates(actor, id);
  }
  @Mutation(() => Boolean) acknowledgeReviewInvitation(
    @CurrentUser("id") actor: string,
    @Args("invitationId", { type: () => ID }, new ParseUUIDPipe({ exceptionFactory: () => new BadRequestException('Thông tin lời mời không hợp lệ.') })) id: string,
  ) {
    return this.reviews.acknowledge(actor, id);
  }
}
