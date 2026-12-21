import { UseGuards } from '@nestjs/common';
import { Args, Field, Float, Int, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { Roles } from '../../common/decorators/roles.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '../users/enums/user-role.enum';
import { AssistantUsageService } from './services/assistant-usage.service';
import { VilaoUsageService } from './services/vilao-usage.service';

@ObjectType()
class AssistantUsagePeriod {
  @Field() date: string;
  @Field() source: string;
  @Field(() => String, { nullable: true }) model: string | null;
  @Field(() => Float) requests: number;
  @Field(() => Float) failures: number;
  @Field(() => Float) inputTokens: number;
  @Field(() => Float) outputTokens: number;
  @Field(() => Float) unknownTokens: number;
  @Field(() => Float) unknownCost: number;
  @Field(() => Float) costUsd: number;
  @Field(() => Float) latencyMs: number;
}

@ObjectType()
class VilaoUsageMetrics {
  @Field(() => Float) requests: number;
  @Field(() => Float) successes: number;
  @Field(() => Float) failures: number;
  @Field(() => Float) inputTokens: number;
  @Field(() => Float) outputTokens: number;
  @Field(() => Float) cacheReadTokens: number;
  @Field(() => Float) totalTokens: number;
  @Field(() => Float) costVnd: number;
  @Field(() => Float) averageLatencyMs: number;
  @Field(() => Float) averageTtftMs: number;
}

@ObjectType()
class VilaoUsageDay extends VilaoUsageMetrics {
  @Field() date: string;
}

@ObjectType()
class VilaoUsageOverview {
  @Field() from: string;
  @Field() to: string;
  @Field(() => VilaoUsageMetrics) summary: VilaoUsageMetrics;
  @Field(() => [VilaoUsageDay]) daily: VilaoUsageDay[];
}

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AssistantUsageResolver {
  constructor(private readonly usage: AssistantUsageService, private readonly vilao: VilaoUsageService) {}

  @Query(() => [AssistantUsagePeriod])
  adminAssistantUsage(@Args('days', { type: () => Int }) days: number) {
    return this.usage.overview(days);
  }

  @Query(() => VilaoUsageOverview)
  adminVilaoUsage(@Args('days', { type: () => Int }) days: number) {
    return this.vilao.overview(days);
  }
}
