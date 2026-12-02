import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class WalletBankAccount {
  @Field(() => ID) id: string;
  @Field(() => ID) driverId: string;
  @Field() bankBin: string;
  @Field() accountHolder: string;
  @Field() lastFour: string;
  @Field() status: string;
}

@ObjectType()
export class WalletBankAccountReview {
  @Field(() => WalletBankAccount) account: WalletBankAccount;
  @Field() accountNumber: string;
}
