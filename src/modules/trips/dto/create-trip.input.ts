import { BookingPointPolicy } from '../enums/booking-point-policy.enum';
import { TripWaypointInput } from './trip-waypoint.input';
import { InputType, Field, ID, Int, Float } from '@nestjs/graphql';
import {
  IsNotEmpty,
  IsUUID,
  IsInt,
  Min,
  Max,
  IsDate,
  IsNumber,
  IsOptional,
  IsString,
  IsBoolean,
  IsEnum,
  ValidateNested,
  IsArray,
  ArrayMaxSize,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { LuggageCapacity } from '../enums/luggage-capacity.enum';
import { TripStopInput } from './trip-stop.input';

@InputType()
export class CreateTripInput {
  @Field(() => ID, { nullable: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID('4', { message: 'Tuyến tham chiếu không hợp lệ.' })
  baselineRouteId?: string;

  @Field(() => ID)
  @IsUUID('4', { message: 'ID phương tiện không hợp lệ' })
  vehicleId: string;

  @Field(() => Date)
  @Type(() => Date)
  @IsDate({ message: 'Thời gian khởi hành không hợp lệ' })
  departureTime: Date;

  @Field(() => Int)
  @IsInt({ message: 'Số ghế phải là số nguyên' })
  @Min(1, { message: 'Phải chia sẻ ít nhất 1 ghế trống' })
  @Max(8, { message: 'Tối đa chia sẻ 8 ghế' })
  totalSeatsOffered: number;

  @Field(() => LuggageCapacity, { nullable: true })
  @IsOptional()
  @IsEnum(LuggageCapacity, { message: 'Loại hành lý không hợp lệ' })
  luggageAllowed?: LuggageCapacity;

  @Field(() => Boolean, { defaultValue: false })
  @IsOptional()
  @IsBoolean()
  isInstantBooking?: boolean;

  @Field(() => BookingPointPolicy, { nullable: true })
  @IsOptional()
  @IsEnum(BookingPointPolicy, { message: 'Chế độ điểm hẹn không hợp lệ.' })
  bookingPointPolicy?: BookingPointPolicy;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  driverNotes?: string;

  @Field(() => TripStopInput)
  @ValidateNested()
  @Type(() => TripStopInput)
  origin: TripStopInput;

  @Field(() => TripStopInput)
  @ValidateNested()
  @Type(() => TripStopInput)
  destination: TripStopInput;

  @Field(() => [TripWaypointInput], {
    nullable: true,
    description: 'Danh sách các trạm dừng trung gian dọc lộ trình (tùy chọn)',
  })
  @ValidateIf((_, v) => v !== undefined)
  @IsArray({ message: 'Danh sách điểm dừng không hợp lệ.' })
  @ArrayMaxSize(5, { message: 'Tối đa 5 điểm dừng nghỉ.' })
  @ValidateNested({ each: true })
  @Type(() => TripWaypointInput)
  waypoints?: TripWaypointInput[];

  @Field(() => Float)
  @IsNumber({}, { message: 'Đơn giá chia sẻ chi phí không hợp lệ' })
  costPerKm: number;
}
