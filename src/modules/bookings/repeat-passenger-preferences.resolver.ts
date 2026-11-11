import { ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { Args, Field, GraphQLISODateTime, ID, Int, Mutation, ObjectType, Query, Resolver } from "@nestjs/graphql";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RepeatPassengerPreferencesService } from "./services/repeat-passenger-preferences.service";

@ObjectType()
class RepeatPassengerPreference {
  @Field(() => ID) passengerId: string;
  @Field(() => Int) discountPercent: number;
  @Field() active: boolean;
}

@ObjectType()
class SavedRepeatPassenger extends RepeatPassengerPreference {
  @Field(() => String, { nullable: true }) avatarUrl?: string | null;
  @Field() name: string;
  @Field(() => ID) bookingId: string;
  @Field(() => GraphQLISODateTime) pickupTime: Date;
  @Field(() => GraphQLISODateTime) latestRideAt: Date;
  @Field(() => Int) sharedRideCount: number;
  @Field() pickupLabel: string;
  @Field() dropoffLabel: string;
}

@ObjectType()
class RecentRepeatPassenger {
  @Field(() => String, { nullable: true }) avatarUrl?: string | null;
  @Field(() => ID) passengerId: string;
  @Field(() => ID) bookingId: string;
  @Field() name: string;
  @Field(() => GraphQLISODateTime) latestRideAt: Date;
  @Field(() => Int) sharedRideCount: number;
  @Field() pickupLabel: string;
  @Field() dropoffLabel: string;
}

@ObjectType()
class RepeatPassengerPage {
  @Field(() => [SavedRepeatPassenger]) items: SavedRepeatPassenger[];
  @Field(() => Int) maxPercent: number;
  @Field(() => ID, { nullable: true }) nextCursor: string | null;
  @Field(() => [RecentRepeatPassenger]) recent: RecentRepeatPassenger[];
}

@ObjectType()
class SaveRepeatPassengerPreferenceResult {
  @Field(() => RepeatPassengerPreference, { nullable: true })
  preference: RepeatPassengerPreference | null;
  @Field(() => Int) maxPercent: number;
}

@Resolver()
@UseGuards(GqlJwtGuard)
export class RepeatPassengerPreferencesResolver {
  constructor(private readonly preferences: RepeatPassengerPreferencesService) {}

  @Query(() => SaveRepeatPassengerPreferenceResult)
  repeatPassengerPreferenceForBooking(
    @CurrentUser("id") driverId: string,
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) bookingId: string,
  ): Promise<SaveRepeatPassengerPreferenceResult> {
    return this.preferences.forBooking(driverId, bookingId);
  }

  @Query(() => RepeatPassengerPage)
  repeatPassengers(
    @CurrentUser("id") driverId: string,
    @Args("after", { type: () => ID, nullable: true }, new ParseUUIDPipe({ optional: true }))
    after: string | undefined,
    @Args("limit", { type: () => Int, defaultValue: 20 }) limit: number,
  ): Promise<RepeatPassengerPage> {
    return this.preferences.list(driverId, after, limit);
  }

  @Mutation(() => SaveRepeatPassengerPreferenceResult)
  saveRepeatPassengerPreference(
    @CurrentUser("id") driverId: string,
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) bookingId: string,
    @Args("discountPercent", { type: () => Int }) discountPercent: number,
  ): Promise<SaveRepeatPassengerPreferenceResult> {
    return this.preferences.save(driverId, bookingId, discountPercent);
  }

  @Mutation(() => RepeatPassengerPreference)
  disableRepeatPassengerPreference(
    @CurrentUser("id") driverId: string,
    @Args("passengerId", { type: () => ID }, ParseUUIDPipe) passengerId: string,
  ): Promise<RepeatPassengerPreference> {
    return this.preferences.disable(driverId, passengerId);
  }
}
