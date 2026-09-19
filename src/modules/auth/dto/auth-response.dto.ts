import { ObjectType, Field } from '@nestjs/graphql';
import { User } from '../../users/entities/user.entity';

@ObjectType()
export class AuthResponse {
  @Field({ nullable: true })
  accessToken?: string;

  @Field(() => User, { nullable: true })
  user?: User;

  @Field({ nullable: true })
  requiresOnboarding?: boolean;

  @Field({ nullable: true })
  tempToken?: string;

  @Field({ nullable: true })
  suggestedName?: string;

  @Field({ nullable: true })
  suggestedEmail?: string;

  @Field({ nullable: true })
  suggestedAvatarUrl?: string;
}

@ObjectType()
export class GenericResponse {
  @Field()
  success: boolean;

  @Field()
  message: string;

  @Field({ nullable: true })
  cooldownSeconds?: number;
}

@ObjectType()
export class VerifyOtpResponse {
  @Field()
  success: boolean;

  @Field({ nullable: true })
  resetToken?: string;

  @Field({ nullable: true })
  message?: string;
}
