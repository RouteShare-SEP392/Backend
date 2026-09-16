import { InputType, Field } from '@nestjs/graphql';
import { IsNotEmpty, IsString } from 'class-validator';

@InputType()
export class SignInInput {
  @Field()
  @IsNotEmpty({ message: 'Số điện thoại hoặc email không được để trống' })
  @IsString()
  emailOrPhone: string;

  @Field()
  @IsNotEmpty({ message: 'Mật khẩu không được để trống' })
  @IsString()
  password: string;
}
