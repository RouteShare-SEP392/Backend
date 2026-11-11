import { Args, Field, ID, InputType, Int } from "@nestjs/graphql";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsEnum,
  IsUUID,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { CreateTripInput } from "./create-trip.input";
import { PublicationMode } from '../recurring-work.types';
@InputType()
export class RecurringPublicationModeInput {
  @Field(()=>ID) @IsUUID() templateId:string;
  @Field() @IsUUID() clientRequestId:string;
  @Field(()=>Int) @IsInt() @Min(1) expectedVersion:number;
  @Field(()=>PublicationMode) @IsEnum(PublicationMode) mode:PublicationMode;
}
@InputType()
export class SaveRecurringTemplateInput {
  @Field(() => ID) @IsUUID("4") clientRequestId: string;
  @Field(() => [Int])
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  weekdays: number[];
  @Field(() => CreateTripInput)
  @ValidateNested()
  @Type(() => CreateTripInput)
  trip: CreateTripInput;
}
@InputType()
export class PublishRecurringBatchInput {
  @Field(() => ID) @IsUUID("4") templateId: string;
  @Field(() => Int) @IsInt() @Min(1) expectedVersion: number;
  @Field(() => ID) @IsUUID("4") clientRequestId: string;
  @Field(() => [String])
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  dates: string[];
}

@InputType()
export class UpdateRecurringScheduleInput {
  @Field(() => ID) @IsUUID("4") clientRequestId: string;
  @Field(() => ID) @IsUUID("4") templateId: string;
  @Field(() => Int) @IsInt() @Min(1) expectedVersion: number;
  @Field(() => [Int])
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  weekdays: number[];
  @Field()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: "Giờ lặp lại không hợp lệ.",
  })
  localTime: string;
}

@InputType()
export class ArchiveRecurringTemplateInput {
  @Field(() => ID) @IsUUID("4") templateId: string;
  @Field(() => ID) @IsUUID("4") clientRequestId: string;
  @Field(() => Int) @IsInt() @Min(1) expectedVersion: number;
}
