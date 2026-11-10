import { UseGuards } from "@nestjs/common";
import { Args, Query, Resolver } from "@nestjs/graphql";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { UserRole } from "../users/enums/user-role.enum";
import { TripChangeAuditService } from "./services/changes/trip-change-audit.service";
import {
  TripAuditFilter,
  TripChangeAuditPage,
  RecurringBatchAuditPage,
  TripChangePolicy,
  RecurringTemplateAuditPage,
  RecurringTemplateChangeAuditPage,
} from "./dto/trip-change-audit.dto";
import { SettingsService } from "../settings/services/settings.service";
@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class TripChangeAdminResolver {
  constructor(
    private readonly service: TripChangeAuditService,
    private readonly settings: SettingsService,
  ) {}
  @Query(() => RecurringTemplateChangeAuditPage)
  adminRecurringTemplateChanges(
    @CurrentUser("role") role: UserRole,
    @Args("filter", { nullable: true }) filter?: TripAuditFilter,
  ) {
    return this.service.templateChanges(role, filter ?? {});
  }
  @Query(() => TripChangeAuditPage) adminTripChanges(
    @CurrentUser("role") role: UserRole,
    @Args("filter", { nullable: true }) filter?: TripAuditFilter,
  ) {
    return this.service.changes(role, filter ?? {});
  }
  @Query(() => RecurringBatchAuditPage) adminRecurringBatchAttempts(
    @CurrentUser("role") role: UserRole,
    @Args("filter", { nullable: true }) filter?: TripAuditFilter,
  ) {
    return this.service.batches(role, filter ?? {});
  }
  @Query(() => RecurringTemplateAuditPage) adminRecurringTemplates(
    @CurrentUser("role") role: UserRole,
    @Args("filter", { nullable: true }) filter?: TripAuditFilter,
  ) {
    return this.service.templates(role, filter ?? {});
  }
  @Query(() => TripChangePolicy) async adminTripChangePolicy() {
    const policy = await this.settings.getAppSettings();
    return {
      tripScheduleChangeToleranceMinutes:
        policy.tripScheduleChangeToleranceMinutes,
    };
  }
}
