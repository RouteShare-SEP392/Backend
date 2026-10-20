import { InputType, Field, ID, Int } from '@nestjs/graphql';
import { IsUUID, IsInt, Min, Max } from 'class-validator';

@InputType()
export class RequestBookingInput {
  @Field(() => ID)
  @IsUUID('4', { message: 'ID chuyến đi không hợp lệ' })
  tripId: string;

  @Field(() => ID)
  @IsUUID('4', { message: 'ID điểm đón không hợp lệ' })
  pickupStopId: string;

  @Field(() => ID)
  @IsUUID('4', { message: 'ID điểm trả không hợp lệ' })
  dropoffStopId: string;

  @Field(() => Int, { defaultValue: 1 })
  @IsInt({ message: 'Số ghế phải là số nguyên' })
  @Min(1, { message: 'Phải đặt ít nhất 1 ghế' })
  @Max(8, { message: 'Tối đa đặt 8 ghế' })
  seatsBooked: number;
}
