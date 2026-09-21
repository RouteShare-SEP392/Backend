import { InputType, Field } from '@nestjs/graphql';
import { IsNotEmpty, IsString, IsEnum, IsOptional, ValidateIf } from 'class-validator';
import { DriverVerificationType } from '../enums/driver-verification-type.enum';
import { LicenseClass } from '../enums/license-class.enum';

@InputType()
export class SubmitDriverVerificationInput {
  @Field(() => DriverVerificationType)
  @IsEnum(DriverVerificationType, { message: 'Loại tài liệu xác thực không hợp lệ' })
  type: DriverVerificationType;

  @Field(() => LicenseClass, { nullable: true })
  @ValidateIf((o) => o.type === DriverVerificationType.DRIVER_LICENSE)
  @IsNotEmpty({ message: 'Bắt buộc chọn Hạng giấy phép lái xe khi nộp GPLX' })
  @IsEnum(LicenseClass, { message: 'Hạng giấy phép lái xe không hợp lệ' })
  licenseClass?: LicenseClass;

  @Field()
  @IsNotEmpty({ message: 'Số giấy tờ không được để trống' })
  @IsString()
  documentNumber: string;

  @Field()
  @IsNotEmpty({ message: 'Ảnh mặt trước giấy tờ không được để trống' })
  @IsString()
  frontPhotoUrl: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  backPhotoUrl?: string;
}
