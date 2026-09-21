import { InputType, Field, ID } from '@nestjs/graphql';
import { IsNotEmpty, IsUUID, IsString, IsEnum, IsOptional } from 'class-validator';
import { VehicleVerificationType } from '../enums/vehicle-verification-type.enum';

@InputType()
export class SubmitVehicleVerificationInput {
  @Field(() => ID)
  @IsUUID('4', { message: 'Mã xe không hợp lệ' })
  vehicleId: string;

  @Field(() => VehicleVerificationType, { defaultValue: VehicleVerificationType.VEHICLE_REGISTRATION })
  @IsEnum(VehicleVerificationType, { message: 'Loại giấy tờ xe không hợp lệ' })
  documentType: VehicleVerificationType;

  @Field()
  @IsNotEmpty({ message: 'Số giấy đăng ký xe không được để trống' })
  @IsString()
  documentNumber: string;

  @Field()
  @IsNotEmpty({ message: 'Ảnh mặt trước giấy đăng ký xe không được để trống' })
  @IsString()
  frontPhotoUrl: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  backPhotoUrl?: string;
}
