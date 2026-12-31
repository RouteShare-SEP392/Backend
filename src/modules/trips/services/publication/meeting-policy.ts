import { BadRequestException } from '@nestjs/common';
import { CreateTripInput } from '../../dto/create-trip.input';
import { BookingPointPolicy } from '../../enums/booking-point-policy.enum';

export function withMeetingPolicy(input: CreateTripInput): CreateTripInput {
  if (!input.waypoints?.length && input.bookingPointPolicy === BookingPointPolicy.PUBLISHED_STOPS_V1)
    throw new BadRequestException('Vui lòng thêm điểm nghỉ hoặc chọn lại hình thức đón trả.');
  return {
    ...input,
    bookingPointPolicy: input.waypoints?.length
      ? BookingPointPolicy.PUBLISHED_STOPS_V1
      : input.bookingPointPolicy ?? BookingPointPolicy.ALONG_ROUTE_V1,
    waypoints: input.waypoints?.map(stop => ({
      ...stop,
      allowsPickup: true,
      allowsDropoff: true,
    })),
  };
}
