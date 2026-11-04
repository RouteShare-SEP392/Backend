import { Field, ID, Int, ObjectType } from "@nestjs/graphql";

@ObjectType()
export class ReviewHistoryItem {
  @Field(() => ID) id: string;
  @Field(() => ID) bookingId: string;
  @Field(() => ID) tripId: string;
  /** Reviewer's role; reviews.role stores the reviewee's role. */
  @Field() role: string;
  @Field() revieweeName: string;
  @Field(() => Int) rating: number;
  @Field(() => [String]) feedbackCodes: string[];
  @Field({ nullable: true }) comment?: string;
  @Field() createdAt: Date;
  @Field() plannedPickupTime: Date;
  @Field() pickupLabel: string;
  @Field() dropoffLabel: string;
  @Field(() => Int) seats: number;
}

@ObjectType()
export class ReviewHistoryPage {
  @Field(() => [ReviewHistoryItem]) items: ReviewHistoryItem[];
  @Field() hasNextPage: boolean;
  @Field(() => String, { nullable: true }) endCursor: string | null;
}
