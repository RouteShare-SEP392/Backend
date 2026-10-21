import { UseGuards } from '@nestjs/common';
import { Args, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { BookingDto, BookingPage } from './dto/booking.dto';
import { CreateBookingInput } from './dto/create-booking.input';
import { BookingCommandService } from './services/booking-command.service';
import { BookingQueryService } from './services/booking-query.service';

@Resolver(() => BookingDto)
@UseGuards(GqlJwtGuard)
export class BookingsResolver {
  constructor(private readonly commands: BookingCommandService, private readonly queries: BookingQueryService) {}

  @Mutation(() => BookingDto)
  async createBooking(@CurrentUser('id') userId: string, @Args('input') input: CreateBookingInput) {
    return BookingDto.from(await this.commands.create(userId, input));
  }

  @Mutation(() => BookingDto)
  async confirmBooking(@CurrentUser('id') userId: string, @Args('id', {type: () => ID}) id: string) {
    return BookingDto.from(await this.commands.confirm(userId, id));
  }

  @Mutation(() => BookingDto)
  async rejectBooking(@CurrentUser('id') userId: string, @Args('id', {type: () => ID}) id: string) {
    return BookingDto.from(await this.commands.reject(userId, id));
  }

  @Mutation(() => BookingDto)
  async cancelBooking(@CurrentUser('id') userId: string, @Args('id', {type: () => ID}) id: string) {
    return BookingDto.from(await this.commands.cancel(userId, id));
  }

  @Query(() => BookingDto)
  booking(@CurrentUser('id') userId: string, @Args('id', {type: () => ID}) id: string) {
    return this.queries.findForActor(userId, id);
  }

  @Query(() => BookingPage)
  myBookings(@CurrentUser('id') userId: string,
    @Args('first', {type: () => Int, defaultValue: 20}) first: number,
    @Args('after', {type: () => String, nullable: true}) after?: string) {
    return this.queries.listForActor(userId, first, after);
  }
}
