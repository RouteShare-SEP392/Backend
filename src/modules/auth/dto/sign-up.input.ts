import { InputType, Field } from '@nestjs/graphql';
import { IsNotEmpty, IsString, MinLength, IsOptional, IsEmail, Matches } from 'class-validator';
import { UserRole } from '../../users/enums/user-role.enum';

@InputType()
export class SignUpInput {
  @Field()
  @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
  @Matches(/^[0-9+]{9,15}$/, { message: 'Số điện thoại không đúng định dạng' })
  phoneNumber: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  email?: string;

  @Field()
  @IsNotEmpty({ message: 'Mật khẩu không được để trống' })
  @MinLength(8, { message: 'Mật khẩu phải có ít nhất 8 ký tự' })
  password: string;

  @Field()
  @IsNotEmpty({ message: 'Họ và tên không được để trống' })
  @IsString()
  fullName: string;

  @Field(() => UserRole, { defaultValue: UserRole.PASSENGER })
  @IsOptional()
  role?: UserRole;
}
