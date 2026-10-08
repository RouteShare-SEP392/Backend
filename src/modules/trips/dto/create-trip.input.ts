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
} from 'class-validator';
import { Type } from 'class-transformer';
import { LuggageCapacity } from '../enums/luggage-capacity.enum';
import { TripStopInput } from './trip-stop.input';

@InputType()
export class CreateTripInput {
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

  @Field(() => [TripStopInput], {
    nullable: true,
    description: 'Danh sách các trạm dừng trung gian dọc lộ trình (tùy chọn)',
  })
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => TripStopInput)
  waypoints?: TripStopInput[];

  @Field(() => Float)
  @IsNumber({}, { message: 'Đơn giá chia sẻ chi phí không hợp lệ' })
  @Min(500, { message: 'Đơn giá tối thiểu là 500 VNĐ / km' })
  @Max(3000, {
    message: 'Đơn giá vượt quá trần quy định cho phép chia sẻ phi thương mại',
  })
  costPerKm: number;
}
