import { UseGuards } from "@nestjs/common";
import { Args, Mutation, Query, Resolver } from "@nestjs/graphql";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AllowLockedAccount } from '../../common/decorators/allow-locked-account.decorator';
import { UserRole } from "../users/enums/user-role.enum";
import { AppSettings } from "./dto/app-settings.dto";
import { UpdateSystemSettingsInput } from "./dto/update-system-settings.input";
import { SettingsService } from "./services/settings.service";
@Resolver()
export class SettingsResolver {
  constructor(private readonly settings: SettingsService) {}
  @Query(() => AppSettings)
  @AllowLockedAccount()
  @UseGuards(GqlJwtGuard)
  appSettings() {
    return this.settings.getAppSettings();
  }
  @Query(() => AppSettings)
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  adminSystemSettings() {
    return this.settings.getAppSettings();
  }
  @Mutation(() => AppSettings)
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  updateSystemSettings(
    @CurrentUser("id") adminId: string,
    @Args("input") input: UpdateSystemSettingsInput,
    @Args("expected", { nullable: true }) expected?: UpdateSystemSettingsInput,
  ) {
    return this.settings.updateSettings(adminId, input, expected);
  }
}
