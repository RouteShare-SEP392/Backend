import { Field, ID, InputType, Int } from "@nestjs/graphql";
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsDate,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  isUUID,
  MaxLength,
  Min,
  ValidateBy,
  ValidateNested,
} from "class-validator";
import { CreateTripInput } from "./create-trip.input";

// Standard publication generates v4 IDs. Assistant retries reuse a deterministic v8 ID.
const IsPublishedTripId = () =>
  ValidateBy(
    {
      name: "isPublishedTripId",
      validator: {
        validate: (id: unknown) =>
          typeof id === "string" && (isUUID(id, "4") || isUUID(id, "8")),
      },
    },
    { message: "Mã chuyến đi không hợp lệ." },
  );

@InputType()
export class CancelDriverTripInput {
  @Field(() => ID) @IsPublishedTripId() tripId: string;
  @Field(() => Int) @IsInt() @Min(1) expectedRevision: number;
  @Field(() => ID) @IsUUID("4") clientRequestId: string;
  @Field() @IsString() @MaxLength(200) explanation: string;
}
@InputType()
export class PreviewTripChangeInput {
  @Field(() => ID) @IsPublishedTripId() tripId: string;
  @Field(() => Int) @IsInt() @Min(1) expectedRevision: number;
  @Field(() => Date) @Type(() => Date) @IsDate() departureTime: Date;
  @Field(() => CreateTripInput, { nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateTripInput)
  route?: CreateTripInput;
}
@InputType()
export class ChangeTripInput extends PreviewTripChangeInput {
  @Field(() => ID) @IsUUID("4") clientRequestId: string;
  @Field() @IsString() previewFingerprint: string;
  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  confirmReplacement?: boolean;
  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  explanation?: string;
}
