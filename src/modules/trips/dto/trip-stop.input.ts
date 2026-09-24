import { InputType, Field, Float } from '@nestjs/graphql';
import { IsNotEmpty, IsNumber, IsString } from 'class-validator';

@InputType()
export class TripStopInput {
  @Field(() => String)
  @IsNotEmpty({ message: 'Tên điểm dừng không được để trống' })
  @IsString()
  stopName: string;

  @Field(() => String)
  @IsNotEmpty({ message: 'Địa chỉ điểm dừng không được để trống' })
  @IsString()
  stopAddress: string;

  @Field(() => Float)
  @IsNumber({}, { message: 'Vĩ độ không hợp lệ' })
  latitude: number;

  @Field(() => Float)
  @IsNumber({}, { message: 'Kinh độ không hợp lệ' })
  longitude: number;
}
