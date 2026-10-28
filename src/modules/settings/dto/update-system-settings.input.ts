import { Field, Float, InputType, Int } from "@nestjs/graphql";
import { IsNumber, ValidateIf } from "class-validator";
const numeric = { message: "Giá trị cấu hình phải là số hợp lệ." };
@InputType()
export class UpdateSystemSettingsInput {
  @Field(() => Float, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  minCostPerKm?: number;
  @Field(() => Float, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  maxCostPerKm?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  defaultSearchRadiusMeters?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  minDepartureLeadMinutes?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  maxStopWaitMinutes?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  maxWaypointDistanceMeters?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  behaviorSearchEnabled?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  behaviorSearchHistoryLimit?: number;
}
