import { Field, Float, InputType, Int } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsDate, IsEnum, IsInt, IsOptional, Max, Min, ValidateNested } from 'class-validator';
import { LatLngInput } from '../../maps/dto/lat-lng.input';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';

@InputType()
export class SearchTripsInput {
  @Field(() => LatLngInput, {
    description: 'Tọa độ điểm đón hành khách muốn lên xe',
  })
  @ValidateNested()
  @Type(() => LatLngInput)
  origin: LatLngInput;

  @Field(() => LatLngInput, {
    description: 'Tọa độ điểm đến hành khách muốn xuống xe',
  })
  @ValidateNested()
  @Type(() => LatLngInput)
  destination: LatLngInput;

  @Field(() => Date, { description: 'Thời gian khởi hành mong muốn (UTC ISO)' })
  @Type(() => Date)
  @IsDate({ message: 'Thời gian khởi hành không hợp lệ' })
  departureTime: Date;

  @Field(() => Int, {
    defaultValue: 1,
    description: 'Số ghế hành khách cần đặt',
  })
  @IsInt()
  @Min(1)
  @Max(4)
  seatsNeeded: number = 1;

  @Field(() => Int, {
    nullable: true,
    description: 'Khoảng thời gian chấp nhận quanh giờ tìm kiếm (phút)',
  })
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(360)
  timeWindowMinutes?: number;

  // Không đặt default GraphQL: omission/null phải tới service để dùng config admin.
  @Field(() => Float, {
    nullable: true,
    description:
      'Bán kính tối đa (km) từ điểm đón hành khách đến tuyến chuyến đi (mặc định theo cài đặt, tối đa 5km)',
  })
  @IsOptional()
  @Min(0.5)
  @Max(50)
  maxPickupRadiusKm?: number;

  // Không đặt default GraphQL: omission/null phải tới service để dùng config admin.
  @Field(() => Float, {
    nullable: true,
    description:
      'Bán kính tối đa (km) từ điểm đến hành khách đến tuyến chuyến đi (mặc định theo cài đặt, tối đa 5km)',
  })
  @IsOptional()
  @Min(0.5)
  @Max(50)
  maxDropoffRadiusKm?: number;

  @Field(() => VehicleType, {
    nullable: true,
    description: 'Lọc theo loại phương tiện (tùy chọn — v2 UI)',
  })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  @Field(() => [VehicleType], {
    nullable: true,
    description: 'Match any of these vehicle types. Ignored if vehicleType is set.',
  })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(Object.keys(VehicleType).length)
  @IsEnum(VehicleType, { each: true })
  vehicleTypes?: VehicleType[];
}
