import { InputType, Field } from '@nestjs/graphql';
import { IsEmail, IsNotEmpty, MinLength, IsOptional } from 'class-validator';

@InputType()
export class ResetPasswordInput {
  @Field({ nullable: true })
  @IsOptional()
  resetToken?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsEmail({}, { message: 'Email không hợp lệ.' })
  email?: string;

  @Field({ nullable: true })
  @IsOptional()
  otp?: string;

  @Field()
  @MinLength(8, { message: 'Mật khẩu mới phải có tối thiểu 8 ký tự.' })
  newPassword: string;
}

@InputType()
export class CompleteGoogleOnboardingInput {
  @Field()
  @IsNotEmpty({ message: 'Token tạm thời không hợp lệ.' })
  tempToken: string;

  @Field()
  @IsNotEmpty({ message: 'Vui lòng nhập số điện thoại.' })
  phone: string;

  @Field()
  @IsNotEmpty({ message: 'Vui lòng nhập mã OTP.' })
  otp: string;
}
