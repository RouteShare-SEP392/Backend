import { InputType, Field, ID, registerEnumType } from '@nestjs/graphql';
import { IsUUID, IsEnum, IsOptional, IsString } from 'class-validator';

export enum BookingDecision {
  ACCEPT = 'ACCEPT',
  REJECT = 'REJECT',
}

registerEnumType(BookingDecision, {
  name: 'BookingDecision',
  description: 'Quyết định phê duyệt đặt chỗ của tài xế',
});

@InputType()
export class RespondBookingInput {
  @Field(() => ID)
  @IsUUID('4', { message: 'ID đặt chỗ không hợp lệ' })
  bookingId: string;

  @Field(() => BookingDecision)
  @IsEnum(BookingDecision, { message: 'Quyết định không hợp lệ' })
  decision: BookingDecision;

  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  reason?: string;
}
