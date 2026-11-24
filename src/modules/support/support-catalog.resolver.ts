import { UseGuards } from "@nestjs/common";
import { Args, ID, Query, Resolver } from "@nestjs/graphql";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { SupportCatalog } from "./dto/support-catalog.dto";
import { SupportCatalogService } from "./services/support-catalog.service";

@Resolver()
@UseGuards(GqlJwtGuard)
export class SupportCatalogResolver {
  constructor(private readonly catalog: SupportCatalogService) {}

  @Query(() => SupportCatalog)
  postTripSupportCatalog(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID, nullable: true }) bookingId?: string,
    @Args("tripId", { type: () => ID, nullable: true }) tripId?: string,
  ): Promise<SupportCatalog> {
    return this.catalog.list(actor, bookingId, tripId);
  }
}
