import { Args, Mutation, Query, Resolver } from "@nestjs/graphql";
import { UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { TripChangeService } from "./services/changes/trip-change.service";
import {
  CancelDriverTripInput,
  ChangeTripInput,
  PreviewTripChangeInput,
} from "./dto/trip-change.input";
import { TripChangePreview, TripChangeResult } from "./dto/trip-change.dto";
@Resolver()
@UseGuards(GqlJwtGuard)
export class TripChangeResolver {
  constructor(private readonly service: TripChangeService) {}
  @Mutation(() => TripChangeResult) cancelDriverTrip(
    @CurrentUser("id") owner: string,
    @Args("input") input: CancelDriverTripInput,
  ) {
    return this.service.cancelTrip(owner, input);
  }
  @Query(() => TripChangePreview) previewTripChange(
    @CurrentUser("id") owner: string,
    @Args("input") input: PreviewTripChangeInput,
  ) {
    return this.service.previewTripChange(owner, input);
  }
  @Mutation(() => TripChangeResult) changeDriverTrip(
    @CurrentUser("id") owner: string,
    @Args("input") input: ChangeTripInput,
  ) {
    return this.service.changeTrip(owner, input);
  }
}
