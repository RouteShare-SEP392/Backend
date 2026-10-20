import { Resolver, Query, Mutation, Args, ID, ResolveField, Parent, Int } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BookingsService } from './services/bookings.service';
import { Booking } from './entities/booking.entity';
import { BookingStatus } from './enums/booking-status.enum';
import { RequestBookingInput } from './dto/request-booking.input';
import { RespondBookingInput } from './dto/respond-booking.input';
import { CancelBookingInput } from './dto/cancel-booking.input';

@Resolver(() => Booking)
export class BookingsResolver {
  constructor(private readonly bookingsService: BookingsService) {}

  @Query(() => [Booking], { description: 'Danh sách đặt chỗ của hành khách hiện tại' })
  @UseGuards(GqlJwtGuard)
  async myBookings(
    @CurrentUser('id') userId: string,
    @Args('status', { type: () => BookingStatus, nullable: true }) status?: BookingStatus,
  ): Promise<Booking[]> {
    return this.bookingsService.findMyBookings(userId, status);
  }

  @Query(() => [Booking], { description: 'Danh sách hành khách đặt chỗ trên chuyến đi của tài xế' })
  @UseGuards(GqlJwtGuard)
  async tripBookings(
    @CurrentUser('id') driverId: string,
    @Args('tripId', { type: () => ID }) tripId: string,
  ): Promise<Booking[]> {
    return this.bookingsService.findTripBookings(driverId, tripId);
  }

  @Query(() => Booking, { description: 'Chi tiết một lượt đặt chỗ' })
  @UseGuards(GqlJwtGuard)
  async bookingDetail(
    @CurrentUser('id') userId: string,
    @Args('id', { type: () => ID }) id: string,
  ): Promise<Booking> {
    return this.bookingsService.findBookingById(userId, id);
  }

  @Mutation(() => Booking, { description: 'Hành khách gửi yêu cầu đặt chỗ' })
  @UseGuards(GqlJwtGuard)
  async requestBooking(
    @CurrentUser('id') passengerId: string,
    @Args('input') input: RequestBookingInput,
  ): Promise<Booking> {
    return this.bookingsService.requestBooking(passengerId, input);
  }

  @Mutation(() => Booking, { description: 'Tài xế chấp nhận hoặc từ chối yêu cầu đặt chỗ' })
  @UseGuards(GqlJwtGuard)
  async respondBooking(
    @CurrentUser('id') driverId: string,
    @Args('input') input: RespondBookingInput,
  ): Promise<Booking> {
    return this.bookingsService.respondBooking(driverId, input);
  }

  @Mutation(() => Booking, { description: 'Hủy đặt chỗ (Hành khách hoặc Tài xế)' })
  @UseGuards(GqlJwtGuard)
  async cancelBooking(
    @CurrentUser('id') userId: string,
    @Args('input') input: CancelBookingInput,
  ): Promise<Booking> {
    return this.bookingsService.cancelBooking(userId, input);
  }

  @Mutation(() => Booking, { description: 'Tài xế xác nhận đã đón khách lên xe' })
  @UseGuards(GqlJwtGuard)
  async confirmPickup(
    @CurrentUser('id') driverId: string,
    @Args('bookingId', { type: () => ID }) bookingId: string,
  ): Promise<Booking> {
    return this.bookingsService.confirmPickup(driverId, bookingId);
  }

  @Mutation(() => Booking, { description: 'Tài xế xác nhận đã trả khách xuống xe' })
  @UseGuards(GqlJwtGuard)
  async confirmDropoff(
    @CurrentUser('id') driverId: string,
    @Args('bookingId', { type: () => ID }) bookingId: string,
  ): Promise<Booking> {
    return this.bookingsService.confirmDropoff(driverId, bookingId);
  }

  @ResolveField(() => Int, { nullable: true, description: 'Điểm đánh giá của người dùng hiện tại cho booking này' })
  async myRating(
    @Parent() booking: Booking,
    @CurrentUser('id') currentUserId: string,
  ): Promise<number | null> {
    if (!currentUserId) return null;
    return this.bookingsService.findMyRatingForBooking(booking.id, currentUserId);
  }
}
