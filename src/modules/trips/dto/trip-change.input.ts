import { Field, ID, InputType, Int } from "@nestjs/graphql";
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsDate,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { CreateTripInput } from "./create-trip.input";
@InputType()
export class CancelDriverTripInput {
  @Field(() => ID) @IsUUID("4") tripId: string;
  @Field(() => Int) @IsInt() @Min(1) expectedRevision: number;
  @Field(() => ID) @IsUUID("4") clientRequestId: string;
  @Field() @IsString() @MaxLength(200) explanation: string;
}
