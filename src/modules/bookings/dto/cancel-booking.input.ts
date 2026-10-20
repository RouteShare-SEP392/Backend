import { InputType, Field, ID } from '@nestjs/graphql';
import { IsUUID, IsOptional, IsString } from 'class-validator';

@InputType()
export class CancelBookingInput {
  @Field(() => ID)
  @IsUUID('4', { message: 'ID đặt chỗ không hợp lệ' })
  bookingId: string;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  reason?: string;
}
