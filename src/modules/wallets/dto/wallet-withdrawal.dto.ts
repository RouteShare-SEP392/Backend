import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class WalletWithdrawal {
  @Field(() => ID)
  id: string;

  @Field()
  amountVnd: string;

  @Field()
  status: string;
}
