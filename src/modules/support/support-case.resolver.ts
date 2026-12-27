import { UseGuards } from "@nestjs/common";
import { Args, ID, Int, Mutation, Query, Resolver } from "@nestjs/graphql";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AllowLockedAccount } from '../../common/decorators/allow-locked-account.decorator';
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { SubmitSupportCaseInput, SupportCase } from "./dto/support-case.dto";
import { SupportCaseService } from "./services/support-case.service";

@AllowLockedAccount()
@Resolver()
@UseGuards(GqlJwtGuard)
export class SupportCaseResolver {
  constructor(private readonly cases: SupportCaseService) {}

  @Query(() => [SupportCase])
  mySupportCases(
    @CurrentUser("id") actor: string,
    @Args("first", { type: () => Int, defaultValue: 20 }) first: number,
    @Args("before", { type: () => ID, nullable: true }) before?: string,
  ) {
    return this.cases.list(actor, first, before);
  }

  @Query(() => SupportCase)
  mySupportCase(
    @CurrentUser("id") actor: string,
    @Args("id", { type: () => ID }) id: string,
  ) {
    return this.cases.detail(actor, id);
  }

  @Mutation(() => SupportCase)
  submitSupportCase(
    @CurrentUser("id") actor: string,
    @Args("input") input: SubmitSupportCaseInput,
  ) {
    return this.cases.submit(actor, input);
  }

  @Mutation(() => SupportCase)
  reopenSupportCase(
    @CurrentUser("id") actor: string,
    @Args("id", { type: () => ID }) id: string,
    @Args("reason") reason: string,
  ) {
    return this.cases.reopen(actor, id, reason);
  }
}
