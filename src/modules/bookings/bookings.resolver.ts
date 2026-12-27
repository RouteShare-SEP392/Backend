import { ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { Args, ID, Int, Mutation, Query, Resolver } from "@nestjs/graphql";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import {
  BookingDto,
  BookingPage,
  TripPendingBookingCount,
} from "./dto/booking.dto";
import { CreateBookingInput } from "./dto/create-booking.input";
import { BookingCommandService } from "./services/booking-command.service";
import { BookingQueryService } from "./services/booking-query.service";
import { BookingPreviewInput } from "./dto/booking-preview.input";
import { BookingPreviewDto, BookingStopChoicesDto } from "./dto/booking-preview.dto";
import { BookingPreviewService } from "./services/booking-preview.service";
import { BookingStatus } from "./enums/booking-status.enum";
import { BookingListScope } from "./enums/booking-list-scope.enum";
import { DriverTripSummary } from "./dto/driver-trip-summary.dto";
import { DriverTripSummaryService } from "./services/driver-trip-summary.service";

@Resolver(() => BookingDto)
@UseGuards(GqlJwtGuard)
export class BookingsResolver {
  constructor(
    private readonly commands: BookingCommandService,
    private readonly queries: BookingQueryService,
    private readonly previews: BookingPreviewService,
    private readonly summary: DriverTripSummaryService,
  ) {}

  @Query(() => ID, { nullable: true })
  myBookingIdByRequest(
    @CurrentUser("id") passengerId: string,
    @Args("clientRequestId", { type: () => ID }) requestId: string,
  ) {
    return this.queries.myBookingIdByRequest(passengerId, requestId);
  }

  @Query(() => DriverTripSummary)
  driverTripSummary(
    @CurrentUser("id") userId: string,
    @Args("tripId", { type: () => ID }) tripId: string,
  ) {
    return this.summary.get(userId, tripId);
  }

  @Query(() => BookingStopChoicesDto)
  bookingStopChoices(@CurrentUser("id") userId: string, @Args("input") input: BookingPreviewInput) {
    return this.previews.stopChoices(userId, input);
  }

  @Query(() => BookingPreviewDto)
  bookingPreview(
    @CurrentUser("id") userId: string,
    @Args("input") input: BookingPreviewInput,
  ) {
    return this.previews.preview(userId, input);
  }

  @Mutation(() => BookingDto)
  async createBooking(
    @CurrentUser("id") userId: string,
    @Args("input") input: CreateBookingInput,
  ) {
    return BookingDto.from(await this.commands.create(userId, input));
  }

  @Mutation(() => Boolean)
  switchBookingWalletToCash(
    @CurrentUser("id") userId: string,
    @Args("id", { type: () => ID }, ParseUUIDPipe) id: string,
  ) {
    return this.commands.switchWalletToCash(userId, id);
  }

  @Mutation(() => BookingDto)
  async confirmBooking(
    @CurrentUser("id") userId: string,
    @Args("id", { type: () => ID }) id: string,
  ) {
    return BookingDto.from(await this.commands.confirm(userId, id));
  }

  @Mutation(() => BookingDto)
  async rejectBooking(
    @CurrentUser("id") userId: string,
    @Args("id", { type: () => ID }) id: string,
    @Args("explanation", { type: () => String, nullable: true })
    explanation?: string,
  ) {
    return BookingDto.from(await this.commands.reject(userId, id, explanation));
  }

  @Mutation(() => BookingDto)
  async cancelBooking(
    @CurrentUser("id") userId: string,
    @Args("id", { type: () => ID }) id: string,
    @Args("explanation", { type: () => String, nullable: true })
    explanation?: string,
  ) {
    return BookingDto.from(await this.commands.cancel(userId, id, explanation));
  }

  @Query(() => BookingDto)
  booking(
    @CurrentUser("id") userId: string,
    @Args("id", { type: () => ID }) id: string,
  ) {
    return this.queries.findForActor(userId, id);
  }

  @Query(() => BookingPage)
  myBookings(
    @CurrentUser("id") userId: string,
    @Args("first", { type: () => Int, defaultValue: 20 }) first: number,
    @Args("after", { type: () => String, nullable: true }) after?: string,
    @Args("scope", {
      type: () => BookingListScope,
      defaultValue: BookingListScope.ALL,
    })
    scope?: BookingListScope,
  ) {
    return this.queries.listForActor(userId, first, after, scope);
  }

  @Query(() => BookingPage)
  driverTripBookings(
    @CurrentUser("id") userId: string,
    @Args("tripId", { type: () => ID }) tripId: string,
    @Args("first", { type: () => Int, defaultValue: 20 }) first: number,
    @Args("after", { type: () => String, nullable: true }) after?: string,
    @Args("status", { type: () => BookingStatus, nullable: true })
    status?: BookingStatus,
  ) {
    return this.queries.listForDriverTrip(userId, tripId, first, after, status);
  }

  @Query(() => [TripPendingBookingCount])
  myTripPendingBookingCounts(@CurrentUser("id") userId: string) {
    return this.queries.pendingCountsForDriver(userId);
  }

  @Query(() => [BookingDto])
  myUpcomingBookings(@CurrentUser("id") userId: string) {
    return this.queries.upcomingForPassenger(userId);
  }
}
