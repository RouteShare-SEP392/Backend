import { Field, ID, InputType, Int, ObjectType } from "@nestjs/graphql";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
@InputType()
export class ReviewEntryInput {
  @Field(() => ID) @IsUUID() bookingId: string;
  @Field(() => Int) @IsInt() @Min(1) @Max(5) rating: number;
  @Field(() => [String], { nullable: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @ArrayUnique()
  @IsString({ each: true })
  feedbackCodes?: string[];
  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}
@InputType()
export class DriverReviewsInput {
  @Field(() => ID) @IsUUID() tripId: string;
  @Field(() => [ReviewEntryInput])
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ReviewEntryInput)
  entries: ReviewEntryInput[];
}
@ObjectType()
export class ReviewOpportunityFeedback {
  @Field(() => Int) rating: number;
  @Field(() => [String]) feedbackCodes: string[];
  @Field(() => String, { nullable: true }) comment?: string | null;
}

@ObjectType()
export class ReviewOpportunity {
  @Field(() => ID, { nullable: true }) invitationId?: string;
  @Field(() => ID) bookingId: string;
  @Field(() => ID) tripId: string;
  @Field() role: string;
  @Field() revieweeName: string;
  @Field(() => String, { nullable: true }) revieweeAvatarUrl?: string | null;
  @Field(() => Int) seats: number;
  @Field() pickupLabel: string;
  @Field() dropoffLabel: string;
  @Field() canReview: boolean;
  @Field() alreadyReviewed: boolean;
  @Field(() => ReviewOpportunityFeedback, { nullable: true }) submittedReview?: ReviewOpportunityFeedback;
}
