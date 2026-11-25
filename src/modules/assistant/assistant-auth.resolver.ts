import { UseGuards } from '@nestjs/common';
import { Field, Mutation, ObjectType, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { AssistantTokenService } from './services/assistant-token.service';

@ObjectType()
class AssistantSessionToken {
  @Field()
  accessToken!: string;

  @Field(() => Date)
  expiresAt!: Date;
}

@Resolver()
export class AssistantAuthResolver {
  constructor(private readonly tokens: AssistantTokenService) {}

  @Mutation(() => AssistantSessionToken)
  @UseGuards(GqlJwtGuard)
  issueAssistantSessionToken(@CurrentUser('id') actorId: string): AssistantSessionToken {
    return this.tokens.issue(actorId);
  }
}
