import { Field, InputType, Int, ObjectType } from "@nestjs/graphql";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from "class-validator";

@ObjectType()
export class AdminSupportTopic {
  @Field() key: string;
  @Field() label: string;
  @Field(() => Int) sortOrder: number;
  @Field() enabled: boolean;
}

@ObjectType()
export class AdminSupportIssue extends AdminSupportTopic {
  @Field() topicKey: string;
  @Field() prompt: string;
  @Field() audience: string;
  @Field() bookingRequirement: string;
  @Field() answerRequired: boolean;
  @Field() tripWide: boolean;
  @Field(() => Int) priority: number;
}

@ObjectType()
export class AdminSupportCatalog {
  @Field(() => [AdminSupportTopic]) topics: AdminSupportTopic[];
  @Field(() => [AdminSupportIssue]) issues: AdminSupportIssue[];
}

@InputType()
export class SaveSupportTopicInput {
  @Field() @Matches(/^[a-z0-9_]{1,80}$/) key: string;
  @Field() @IsString() @MaxLength(120) label: string;
  @Field(() => Int) @IsInt() @Min(0) sortOrder: number;
  @Field() @IsBoolean() enabled: boolean;
}

@InputType()
export class SaveSupportIssueInput extends SaveSupportTopicInput {
  @Field() @Matches(/^[a-z0-9_]{1,80}$/) topicKey: string;
  @Field() @IsString() @MaxLength(300) prompt: string;
  @Field() @IsIn(["BOTH", "PASSENGER", "DRIVER"]) audience: string;
  @Field()
  @IsIn(["CONFIRMED_HISTORY", "BOARD", "ABSENCE"])
  bookingRequirement: string;
  @Field() @IsBoolean() answerRequired: boolean;
  @Field() @IsBoolean() tripWide: boolean;
  @Field(() => Int, { nullable: true })
  @IsOptional()
  @IsIn([0, 1])
  priority?: number;
}
