import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class WalletTopup {
  @Field(() => ID)
  id: string;

  @Field()
  amountVnd: string;

  @Field()
  state:
    | 'CREATING'
    | 'CHECKOUT_UNAVAILABLE'
    | 'PENDING_PAYMENT'
    | 'CREDITED'
    | 'RECONCILIATION'
    | 'CLOSED';

  @Field(() => String, { nullable: true })
  qrCode: string | null;

  @Field(() => String, { nullable: true })
  checkoutUrl: string | null;
}
