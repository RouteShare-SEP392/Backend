import { UseGuards } from "@nestjs/common";
import { Args, Mutation, Query, Resolver } from "@nestjs/graphql";
import { Roles } from "../../common/decorators/roles.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { UserRole } from "../users/enums/user-role.enum";
import {
  AdminSupportCatalog,
  AdminSupportIssue,
  AdminSupportTopic,
  SaveSupportIssueInput,
  SaveSupportTopicInput,
} from "./dto/admin-support-catalog.dto";
import { AdminSupportCatalogService } from "./services/admin-support-catalog.service";

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminSupportCatalogResolver {
  constructor(private readonly catalog: AdminSupportCatalogService) {}

  @Query(() => AdminSupportCatalog)
  adminSupportCatalog() {
    return this.catalog.list();
  }

  @Mutation(() => AdminSupportTopic)
  saveSupportTopic(@Args("input") input: SaveSupportTopicInput) {
    return this.catalog.saveSupportTopic(input);
  }

  @Mutation(() => AdminSupportIssue)
  saveSupportIssue(@Args("input") input: SaveSupportIssueInput) {
    return this.catalog.saveSupportIssue(input);
  }
}
