import { Module } from "@nestjs/common";
import { ReviewsService } from "./services/reviews.service";
import { ReviewsResolver } from "./reviews.resolver";
@Module({ providers: [ReviewsService, ReviewsResolver] })
export class ReviewsModule {}
