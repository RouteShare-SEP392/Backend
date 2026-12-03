import {
  Args,
  Field,
  ID,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from "@nestjs/graphql";
import { ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { BookingReceiptDocumentService } from "./services/receipts/booking-receipt-document.service";

@ObjectType()
export class BookingReceiptDocumentView {
  @Field(() => ID) id: string;
  @Field(() => String) state: string;
  @Field(() => String, { nullable: true }) downloadUrl?: string;
}

@Resolver()
@UseGuards(GqlJwtGuard)
export class BookingReceiptDocumentResolver {
  constructor(private readonly documents: BookingReceiptDocumentService) {}

  @Mutation(() => BookingReceiptDocumentView)
  requestBookingReceipt(
    @CurrentUser("id") ownerId: string,
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) bookingId: string,
  ) {
    return this.documents.request(ownerId, bookingId);
  }

  @Query(() => BookingReceiptDocumentView)
  myBookingReceipt(
    @CurrentUser("id") ownerId: string,
    @Args("id", { type: () => ID }, ParseUUIDPipe) id: string,
    @Args("download", { type: () => Boolean, defaultValue: false })
    download: boolean,
    @Args("attachment", { type: () => Boolean, defaultValue: false })
    attachment: boolean,
  ) {
    return this.documents.status(ownerId, id, download, attachment);
  }
}
