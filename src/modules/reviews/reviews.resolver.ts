import { Resolver, Query, Mutation, Args, ID } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { ReviewsService } from './services/reviews.service';
import { Review } from './entities/review.entity';
import { CreateReviewInput } from './dto/create-review.input';

@Resolver(() => Review)
export class ReviewsResolver {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Public()
  @Query(() => [Review], { description: 'Danh sách đánh giá của chuyến đi' })
  async tripReviews(@Args('tripId', { type: () => ID }) tripId: string): Promise<Review[]> {
    return this.reviewsService.findTripReviews(tripId);
  }

  @Public()
  @Query(() => [Review], { description: 'Danh sách đánh giá của người dùng (tài xế hoặc hành khách)' })
  async userReviews(@Args('userId', { type: () => ID }) userId: string): Promise<Review[]> {
    return this.reviewsService.findUserReviews(userId);
  }

  @Mutation(() => Review, { description: 'Gửi đánh giá sau khi hoàn thành chuyến đi' })
  @UseGuards(GqlJwtGuard)
  async createReview(
    @CurrentUser('id') reviewerId: string,
    @Args('input') input: CreateReviewInput,
  ): Promise<Review> {
    return this.reviewsService.createReview(reviewerId, input);
  }
}
