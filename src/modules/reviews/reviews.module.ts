import { Module } from "@nestjs/common";
import { ReviewsService } from "./services/reviews.service";
import { ReviewsResolver } from "./reviews.resolver";
import { ReviewHistoryService } from "./services/review-history.service";
@Module({ providers: [ReviewsService, ReviewHistoryService, ReviewsResolver] })
export class ReviewsModule {}
