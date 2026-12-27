import { Args, Float, ID, Mutation, Query, Resolver } from "@nestjs/graphql";
import { ParseUUIDPipe, UseGuards } from "@nestjs/common";
import {
  BookingTransferDto,
  BookingTransferStatusDto,
  ReceivingAccountDto,
  ReceivingAccountInput,
  ReceivingBankDto,
} from "./dto/direct-bank-transfer.dto";
import {
  DirectBankTransferService,
  RECEIVING_BANKS,
} from "./services/direct-bank-transfer.service";
import { AllowLockedAccount } from "../../common/decorators/allow-locked-account.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { BookingOperationService } from "./services/booking-operation.service";
import { TripJourneyOperationService } from "./services/journey/trip-journey-operation.service";
import { BookingReceiptService } from "./services/booking-receipt.service";
import {
  BookingSettlementDto,
  EarlyDropoffQuoteDto,
} from "./dto/booking-settlement.dto";
import { EarlyDropoffService } from "./services/early-dropoff.service";
import { TripInterruptionService } from "./services/journey/trip-interruption.service";
@Resolver()
@UseGuards(GqlJwtGuard)
export class BookingOperationsResolver {
  constructor(
    private readonly operations: BookingOperationService,
    private readonly journey: TripJourneyOperationService,
    private readonly receipts: BookingReceiptService,
    private readonly early: EarlyDropoffService,
    private readonly interruptions: TripInterruptionService,
    private readonly transfers: DirectBankTransferService,
  ) {}
  @AllowLockedAccount()
  @Query(() => [ReceivingBankDto])
  receivingBanks() {
    return RECEIVING_BANKS;
  }

  @Query(() => ReceivingAccountDto, { nullable: true })
  myReceivingAccount(@CurrentUser("id") actor: string) {
    return this.transfers.account(actor);
  }

  @Mutation(() => ReceivingAccountDto)
  saveReceivingAccount(
    @CurrentUser("id") actor: string,
    @Args("input") input: ReceivingAccountInput,
  ) {
    return this.transfers.save(actor, input);
  }

  @Query(() => BookingTransferStatusDto)
  bookingTransferStatus(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) id: string,
  ) {
    return this.transfers.status(actor, id);
  }

  @Mutation(() => BookingTransferDto)
  openBookingTransfer(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) id: string,
  ) {
    return this.transfers.open(actor, id);
  }

  @Mutation(() => BookingSettlementDto)
  confirmBookingTransfer(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) id: string,
  ) {
    return this.receipts.confirmTransfer(actor, id);
  }
  @Mutation(() => Boolean)
  interruptTripForBreakdown(
    @CurrentUser("id") actor: string,
    @Args("tripId", { type: () => ID }) id: string,
    @Args("explanation", { nullable: true }) explanation?: string,
  ) {
    return this.interruptions.breakdown(actor, id, explanation);
  }
  @Query(() => EarlyDropoffQuoteDto, { nullable: true })
  earlyDropoffQuote(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.early.current(actor, id);
  }
  @Mutation(() => EarlyDropoffQuoteDto)
  proposeEarlyDropoff(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
    @Args("latitude", { type: () => Float }) latitude: number,
    @Args("longitude", { type: () => Float }) longitude: number,
    @Args("reason", { nullable: true }) reason?: string,
  ) {
    return this.early.propose(actor, id, { latitude, longitude }, reason);
  }
  @Mutation(() => EarlyDropoffQuoteDto)
  acceptEarlyDropoff(
    @CurrentUser("id") actor: string,
    @Args("quoteId", { type: () => ID }) id: string,
    @Args("revision") revision: string,
  ) {
    return this.early.accept(actor, id, revision);
  }
  @Mutation(() => BookingSettlementDto)
  completeEarlyDropoff(
    @CurrentUser("id") actor: string,
    @Args("quoteId", { type: () => ID }) id: string,
    @Args("revision") revision: string,
  ) {
    return this.early.complete(actor, id, revision);
  }
  @Mutation(() => BookingSettlementDto)
  confirmBookingReceipt(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.receipts.confirm(actor, id);
  }
  @Mutation(() => BookingSettlementDto)
  reportBookingUnpaid(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
    @Args("note", { nullable: true }) note?: string,
  ) {
    return this.receipts.reportUnpaid(actor, id, note);
  }
  @Query(() => String) boardingCode(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.operations.getCode(actor, id);
  }
  @Query(() => String, { nullable: true })
  bookingWalletDropoffCredit(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.operations.walletDropoffCredit(actor, id);
  }
  @Mutation(() => Boolean) arriveAtPickup(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.operations.arrive(actor, id);
  }
  @Mutation(() => Boolean) boardBooking(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
    @Args("code") code: string,
  ) {
    return this.operations.board(actor, id, code);
  }
  @Query(() => String, { nullable: true })
  dropoffCashDue(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
  ) {
    return this.operations.dropoffCashDue(actor, id);
  }
  @Mutation(() => Boolean) alightBooking(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
    @Args("expectedCash", { type: () => String, nullable: true }) expectedCash?: string,
  ) {
    return this.operations.alight(actor, id, expectedCash);
  }
  @Mutation(() => Boolean) reportPassengerAbsence(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) id: string,
    @Args("explanation", { type: () => String, nullable: true })
    explanation?: string,
  ) {
    return this.operations.reportAbsence(actor, id, explanation);
  }
  @Mutation(() => Boolean) arriveAtRest(
    @CurrentUser("id") actor: string,
    @Args("tripId", { type: () => ID }) trip: string,
    @Args("stopId", { type: () => ID }) stop: string,
  ) {
    return this.journey.rest(actor, trip, stop, false);
  }
  @Mutation(() => Boolean) departRest(
    @CurrentUser("id") actor: string,
    @Args("tripId", { type: () => ID }) trip: string,
    @Args("stopId", { type: () => ID }) stop: string,
  ) {
    return this.journey.rest(actor, trip, stop, true);
  }
  @Mutation(() => Boolean) completeTrip(
    @CurrentUser("id") actor: string,
    @Args("tripId", { type: () => ID }) trip: string,
  ) {
    return this.journey.complete(actor, trip);
  }
}
