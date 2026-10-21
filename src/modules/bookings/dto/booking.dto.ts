import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import { BookingStatus } from '../enums/booking-status.enum';
import { Booking } from '../entities/booking.entity';

@ObjectType()
export class BookingDto {
  @Field(() => ID) id: string;
  @Field(() => String) bookingCode: string;
  @Field(() => ID) tripId: string;
  @Field(() => BookingStatus) status: BookingStatus;
  @Field(() => Int) seatsBooked: number;
  @Field(() => String, {nullable: true}) estimatedTotalAmount: string | null;
  @Field(() => Date) plannedPickupTime: Date;
  @Field(() => Date) plannedDropoffTime: Date;
  @Field(() => String) pickupLabel: string;
  @Field(() => String) dropoffLabel: string;
  @Field(() => Date, {nullable: true}) expiresAt: Date | null;
  @Field(() => Date) requestedAt: Date;

  static from(booking: Booking): BookingDto {
    return Object.assign(new BookingDto(), booking);
  }
}

@ObjectType()
export class BookingPage {
  @Field(() => [BookingDto]) items: BookingDto[];
  @Field(() => Boolean) hasNextPage: boolean;
  @Field(() => String, {nullable: true}) endCursor: string | null;
}
