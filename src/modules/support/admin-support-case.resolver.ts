import { UseGuards } from "@nestjs/common";
import { Args, ID, Int, Mutation, Query, Resolver } from "@nestjs/graphql";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { UserRole } from "../users/enums/user-role.enum";
import {
  AdminSupportCase,
  AdminSupportCaseDetail,
  SupportAdmin,
} from "./dto/support-case.dto";
import { AdminSupportCaseService } from "./services/admin-support-case.service";

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminSupportCaseResolver {
  constructor(private readonly cases: AdminSupportCaseService) {}

  @Query(() => [SupportAdmin])
  supportAssignableAdmins() {
    return this.cases.admins();
  }

  @Query(() => [AdminSupportCase])
  adminSupportCases(
    @Args("first", { type: () => Int, defaultValue: 25 }) first: number,
    @Args("after", { type: () => ID, nullable: true }) after?: string,
    @Args("status", { type: () => String, nullable: true }) status?: string,
    @Args("priority", { type: () => Int, nullable: true }) priority?: number,
    @Args("issue", { type: () => String, nullable: true }) issue?: string,
    @Args("assignee", { type: () => ID, nullable: true }) assignee?: string,
  ) {
    return this.cases.list(first, after, status, priority, issue, assignee);
  }

  @Query(() => AdminSupportCaseDetail)
  adminSupportCase(
    @CurrentUser("id") actor: string,
    @Args("id", { type: () => ID }) id: string,
  ) {
    return this.cases.detail(actor, id);
  }

  @Mutation(() => AdminSupportCase)
  claimSupportCase(
    @CurrentUser("id") actor: string,
    @Args("id", { type: () => ID }) id: string,
  ) {
    return this.cases.claim(actor, id);
  }

  @Mutation(() => Boolean)
  saveSupportCaseEvidence(
    @CurrentUser("id") actor: string,
    @Args("id", { type: () => ID }) id: string,
    @Args("messageId", { type: () => ID }) messageId: string,
  ) {
    return this.cases.saveEvidence(actor, id, messageId);
  }

  @Mutation(() => AdminSupportCase)
  publishSupportCaseResult(
    @CurrentUser("id") actor: string,
    @Args("id", { type: () => ID }) id: string,
    @Args("response") response: string,
    @Args("internalNote", { type: () => String, nullable: true })
    internalNote?: string,
  ) {
    return this.cases.publish(actor, id, response, internalNote);
  }

  @Mutation(() => AdminSupportCase)
  requeueSupportCase(
    @CurrentUser("id") actor: string,
    @Args("id", { type: () => ID }) id: string,
    @Args("reason") reason: string,
  ) {
    return this.cases.requeue(actor, id, reason);
  }

  @Mutation(() => AdminSupportCase)
  reassignSupportCase(
    @CurrentUser("id") actor: string,
    @Args("id", { type: () => ID }) id: string,
    @Args("adminId", { type: () => ID }) adminId: string,
  ) {
    return this.cases.reassign(actor, id, adminId);
  }

  @Mutation(() => AdminSupportCase)
  reclassifySupportCase(
    @CurrentUser("id") actor: string,
    @Args("id", { type: () => ID }) id: string,
    @Args("issue") issue: string,
    @Args("reason") reason: string,
  ) {
    return this.cases.reclassify(actor, id, issue, reason);
  }
}
