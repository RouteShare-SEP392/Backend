import { InputType, Field, Int } from '@nestjs/graphql';
import { IsNotEmpty, IsString, IsEnum, IsInt, Min, IsOptional, ArrayMaxSize } from 'class-validator';
import { VehicleType } from '../enums/vehicle-type.enum';

@InputType()
export class CreateVehicleInput {
  @Field()
  @IsNotEmpty({ message: 'Hãng xe không được để trống' })
  @IsString()
  make: string;

  @Field()
  @IsNotEmpty({ message: 'Dòng xe không được để trống' })
  @IsString()
  model: string;

  @Field(() => Int, { nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1990, { message: 'Năm sản xuất xe không hợp lệ' })
  year?: number;

  @Field()
  @IsNotEmpty({ message: 'Màu xe không được để trống' })
  @IsString()
  color: string;

  @Field()
  @IsNotEmpty({ message: 'Biển số xe không được để trống' })
  @IsString()
  plateNumber: string;

  @Field(() => VehicleType, { defaultValue: VehicleType.CAR_4_SEATS })
  @IsEnum(VehicleType, { message: 'Loại phương tiện không hợp lệ' })
  vehicleType: VehicleType;

  @Field(() => Int, { defaultValue: 3 })
  @IsInt()
  @Min(1, { message: 'Số chỗ ngồi tối thiểu là 1' })
  seatCapacity: number;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  photoUrl?: string;

  @Field(() => [String], { defaultValue: [] })
  @IsOptional()
  @ArrayMaxSize(10, { message: 'Tối đa 10 tiện nghi' })
  comfortFeatures: string[];
}
