import { InputType, Field } from '@nestjs/graphql';
import { IsEmail, IsNotEmpty, MinLength, Matches, IsOptional } from 'class-validator';

@InputType()
export class SignUpInput {
  @Field()
  @IsNotEmpty({ message: 'Họ và tên không được để trống.' })
  fullName: string;

  @Field()
  @IsEmail({}, { message: 'Email không hợp lệ.' })
  email: string;

  @Field({ nullable: true })
  @IsOptional()
  @Matches(/^\+?[0-9]{9,15}$/, { message: 'Số điện thoại không đúng định dạng (VD: +84912345678 hoặc 0912345678).' })
  phone?: string;

  @Field()
  @MinLength(8, { message: 'Mật khẩu phải có tối thiểu 8 ký tự.' })
  password: string;

  @Field()
  @IsNotEmpty({ message: 'Vui lòng nhập mã xác thực OTP.' })
  otp: string;
}
