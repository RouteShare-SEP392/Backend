import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

export enum FeePeriod { day = 'day', week = 'week', month = 'month', quarter = 'quarter' }
registerEnumType(FeePeriod, { name: 'FeePeriod' });

@ObjectType()
export class FeeReceivingAccount {
  @Field() bankName: string;
  @Field() accountNumber: string;
  @Field() accountHolder: string;
}

@ObjectType()
export class FeeTopup {
  @Field(() => ID) id: string;
  @Field(() => ID) driverId: string;
  @Field() amount: string;
  @Field() createdAt: Date;
  @Field({ nullable: true }) confirmedAt?: Date;
  @Field(() => FeeReceivingAccount, { nullable: true }) receivingAccount?: FeeReceivingAccount;
}

@ObjectType()
export class FeeEntry {
  @Field(() => ID) id: string;
  @Field() amount: string;
  @Field() kind: string;
  @Field() createdAt: Date;
  @Field({ nullable: true }) note?: string;
}

@ObjectType()
export class FeePolicy {
  @Field(() => Int) publishMode: number;
  @Field({ nullable: true }) effectiveAt?: Date;
  @Field(() => Boolean) walletActive: boolean;
}

@ObjectType()
export class FeeWallet {
  @Field() balance: string;
  @Field() suggestedTopup: string;
  @Field() lowBalance: boolean;
  @Field(() => Int) publishMode: number;
  @Field({ nullable: true }) effectiveAt?: Date;
  @Field(() => FeeTopup, { nullable: true }) pendingTopup?: FeeTopup;
  @Field(() => FeeReceivingAccount, { nullable: true }) receivingAccount?: FeeReceivingAccount;
  @Field(() => [FeeEntry]) entries: FeeEntry[];
}

@ObjectType()
export class FeeReportBucket {
  @Field() start: Date;
  @Field() cash: string;
  @Field() transfer: string;
  @Field() other: string;
}

@ObjectType()
export class FeeReport {
  @Field(() => [FeeReportBucket]) buckets: FeeReportBucket[];
  @Field() start: Date;
  @Field() end: Date;
  @Field() cash: string;
  @Field() transfer: string;
  @Field() other: string;
  @Field() unpaid: string;
  @Field() fees: string;
  @Field() net: string;
  @Field() topups: string;
}

@ObjectType()
export class WalletAuditEntry {
  @Field() transactionCode: string;
  @Field(() => Date, { nullable: true }) refundedAt: Date | null;
  @Field(() => String, { nullable: true }) availableVnd: string | null;
  @Field(() => ID) id: string;
  @Field(() => ID) driverId: string;
  @Field() kind: string;
  @Field() status: string;
  @Field() amount: string;
  @Field() reference: string;
  @Field() createdAt: Date;
}
