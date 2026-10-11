import { InputType, Field, Float } from '@nestjs/graphql';
import { IsNotEmpty, IsNumber, IsString, IsLatitude, IsLongitude } from 'class-validator';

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
  @IsLatitude({ message: 'Vĩ độ phải nằm trong khoảng -90 đến 90.' })
  latitude: number;

  @Field(() => Float)
  @IsNumber({}, { message: 'Kinh độ không hợp lệ' })
  @IsLongitude({ message: 'Kinh độ phải nằm trong khoảng -180 đến 180.' })
  longitude: number;
}
