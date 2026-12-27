import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Args, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '../users/enums/user-role.enum';
import { ConductAccountRole, ConductDeductionPreview, ConductHistory, ConductTopic, DeductConductInput } from './conduct.dto';
import { ConductRule, SaveConductRuleInput } from './conduct.dto';
import { ConductService } from './conduct.service';

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
export class ConductResolver {
  constructor(private readonly conduct: ConductService) {}

  @Query(() => [ConductTopic])
  @Roles(UserRole.ADMIN)
  adminConductCatalog(@Args('includeInactive', {type: () => Boolean, defaultValue: false}) includeInactive: boolean) {
    return this.conduct.catalog(includeInactive);
  }

  @Mutation(() => ConductRule)
  @Roles(UserRole.ADMIN)
  saveConductRule(@CurrentUser('id') actor: string, @Args('input') input: SaveConductRuleInput) {
    return this.conduct.saveRule(actor,input);
  }

  @Query(() => ConductHistory)
  myConductHistory(@CurrentUser('id') id: string, @Args('role', { type: () => ConductAccountRole }) role: ConductAccountRole,
    @Args('page', { type: () => Int, defaultValue: 1 }) page: number) {
    return this.conduct.history(id, role, page);
  }

  @Query(() => ConductHistory)
  @Roles(UserRole.ADMIN)
  adminAccountConduct(@Args('userId', { type: () => ID }, ParseUUIDPipe) id: string,
    @Args('role', { type: () => ConductAccountRole }) role: ConductAccountRole,
    @Args('page', { type: () => Int, defaultValue: 1 }) page: number) {
    return this.conduct.history(id, role, page);
  }

  @Mutation(() => ID)
  @Roles(UserRole.ADMIN)
  adminDeductConduct(@CurrentUser('id') admin: string, @Args('input') input: DeductConductInput) {
    return this.conduct.deduct(admin, input);
  }

  @Query(() => ConductDeductionPreview)
  @Roles(UserRole.ADMIN)
  adminPreviewSupportCaseDeduction(@CurrentUser('id') admin: string,
    @Args('caseId', { type: () => ID }, ParseUUIDPipe) caseId: string,
    @Args('code') code: string, @Args('expectedVersion', { type: () => Int }) expectedVersion: number) {
    return this.conduct.previewCaseDeduction(admin, caseId, code, expectedVersion);
  }

  @Mutation(() => ID)
  @Roles(UserRole.ADMIN)
  adminDeductSupportCaseConduct(@CurrentUser('id') admin: string,
    @Args('caseId', { type: () => ID }, ParseUUIDPipe) caseId: string,
    @Args('code') code: string, @Args('reason') reason: string, @Args('expectedVersion', {type: () => Int, nullable:true}) expectedVersion?:number) {
    return this.conduct.deductFromCase(admin, caseId, code, reason, expectedVersion);
  }

  @Mutation(() => ID)
  @Roles(UserRole.ADMIN)
  adminReverseConduct(@CurrentUser('id') admin: string,
    @Args('decisionId', { type: () => ID }, ParseUUIDPipe) decisionId: string, @Args('reason') reason: string) {
    return this.conduct.reverse(admin, decisionId, reason);
  }
}
