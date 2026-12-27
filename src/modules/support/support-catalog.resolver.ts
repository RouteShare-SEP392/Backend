import { UseGuards } from "@nestjs/common";
import { Args, ID, Query, Resolver } from "@nestjs/graphql";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AllowLockedAccount } from '../../common/decorators/allow-locked-account.decorator';
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RecentSupportSubject, SupportCatalog } from "./dto/support-catalog.dto";
import { SupportCatalogService } from "./services/support-catalog.service";

@AllowLockedAccount()
@Resolver()
@UseGuards(GqlJwtGuard)
export class SupportCatalogResolver {
  constructor(private readonly catalog: SupportCatalogService) {}

  @Query(() => [RecentSupportSubject])
  myRecentSupportSubjects(@CurrentUser("id") actor: string, @Args("role") role: string) {
    return this.catalog.recentSubjects(actor, role);
  }

  @Query(() => SupportCatalog)
  postTripSupportCatalog(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID, nullable: true }) bookingId?: string,
    @Args("tripId", { type: () => ID, nullable: true }) tripId?: string,
  ): Promise<SupportCatalog> {
    return this.catalog.list(actor, bookingId, tripId);
  }
}
