import { Field, InputType, ObjectType } from "@nestjs/graphql";
import { IsBoolean, IsString, Matches, MaxLength } from "class-validator";

@ObjectType()
export class ReceivingBankDto {
  @Field() bin: string;
  @Field() name: string;
}

@ObjectType()
export class ReceivingAccountDto {
  @Field() bankBin: string;
  @Field() accountNumber: string;
  @Field() accountHolder: string;
  @Field() enabled: boolean;
}

@InputType()
export class ReceivingAccountInput {
  @Field()
  @Matches(/^\d{6}$/, { message: "Ngân hàng không hợp lệ." })
  bankBin: string;
  @Field()
  @Matches(/^\d{1,32}$/, { message: "Số tài khoản không hợp lệ." })
  accountNumber: string;
  @Field()
  @IsString()
  @MaxLength(80, { message: "Tên chủ tài khoản tối đa 80 ký tự." })
  accountHolder: string;
  @Field() @IsBoolean() enabled: boolean;
}

@ObjectType()
export class BookingTransferDto {
  @Field() bankBin: string;
  @Field() bankName: string;
  @Field() accountNumber: string;
  @Field() accountHolder: string;
  @Field() amount: string;
  @Field() reference: string;
  @Field() qrPayload: string;
}

@ObjectType()
export class BookingTransferStatusDto {
  @Field() available: boolean;
  @Field(() => String, { nullable: true }) reference?: string;
}
