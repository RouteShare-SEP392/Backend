import { Field, Float, ID, ObjectType } from "@nestjs/graphql";
import { BookingCollectionState } from "../enums/booking-collection-state.enum";
@ObjectType()
export class BookingSettlementDto {
  @Field(() => ID) bookingId: string;
  @Field() fareStatus: string;
  @Field({ nullable: true }) totalAmount?: string;
  @Field(() => BookingCollectionState) collectionState: BookingCollectionState;
  @Field(() => Date, { nullable: true }) receiptConfirmedAt?: Date;
  @Field({ nullable: true }) exemptionReason?: string;
}
@ObjectType()
export class EarlyDropoffQuoteDto {
  @Field(() => Float, { nullable: true }) latitude?: number;
  @Field(() => Float, { nullable: true }) longitude?: number;
  @Field(() => ID) id: string;
  @Field(() => ID) bookingId: string;
  @Field() revision: string;
  @Field(() => ID) tripLegId: string;
  @Field() fraction: string;
  @Field() totalAmount: string;
  @Field() remainingObligationAmount: string;
  @Field() passengerAccepted: boolean;
  @Field(() => String, { nullable: true }) walletDriverCreditVnd?: string | null;
}
