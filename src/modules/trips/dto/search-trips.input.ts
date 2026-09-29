import { Field, Float, InputType, Int } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { LatLngInput } from '../../../core/routing/dto/lat-lng.input';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';

@InputType()
export class SearchTripsInput {
  @Field(() => LatLngInput, { description: 'Tọa độ điểm đón hành khách muốn lên xe' })
  @ValidateNested()
  @Type(() => LatLngInput)
  origin: LatLngInput;

  @Field(() => LatLngInput, { description: 'Tọa độ điểm đến hành khách muốn xuống xe' })
  @ValidateNested()
  @Type(() => LatLngInput)
  destination: LatLngInput;

  @Field(() => Date, { description: 'Thời gian khởi hành mong muốn (UTC ISO)' })
  @Type(() => Date)
  @IsDate({ message: 'Thời gian khởi hành không hợp lệ' })
  departureTime: Date;

  @Field(() => Int, { defaultValue: 1, description: 'Số ghế hành khách cần đặt' })
  @IsInt()
  @Min(1)
  @Max(4)
  seatsNeeded: number = 1;

  @Field(() => Int, {
    defaultValue: 60,
    description: 'Khoảng thời gian chấp nhận quanh giờ tìm kiếm (phút)',
  })
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(360)
  timeWindowMinutes?: number = 60;

  @Field(() => Float, {
    defaultValue: 10,
    description: 'Bán kính tối đa (km) từ điểm đón hành khách đến điểm xuất phát chuyến',
  })
  @IsOptional()
  @Min(1)
  @Max(50)
  maxPickupRadiusKm?: number = 10;

  @Field(() => Float, {
    defaultValue: 10,
    description: 'Bán kính tối đa (km) từ điểm đến hành khách đến điểm kết thúc chuyến',
  })
  @IsOptional()
  @Min(1)
  @Max(50)
  maxDropoffRadiusKm?: number = 10;

  @Field(() => VehicleType, {
    nullable: true,
    description: 'Lọc theo loại phương tiện (tùy chọn — v2 UI)',
  })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;
}
