import { InputType, Field } from '@nestjs/graphql';
import { IsNotEmpty } from 'class-validator';

@InputType()
export class SignInInput {
  @Field({ description: 'Email hoặc Số điện thoại của người dùng' })
  @IsNotEmpty({ message: 'Vui lòng nhập email hoặc số điện thoại.' })
  identifier: string;

  @Field()
  @IsNotEmpty({ message: 'Vui lòng nhập mật khẩu.' })
  password: string;
}
