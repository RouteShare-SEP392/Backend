import { Field, Float, InputType, Int } from "@nestjs/graphql";
import { IsInt, IsNumber, IsString, Matches, ValidateIf } from "class-validator";
const numeric = { message: "Giá trị cấu hình phải là số hợp lệ." };
@InputType()
export class UpdateSystemSettingsInput {
  @Field(() => Int, {nullable:true}) @ValidateIf((_,v)=>v!==undefined) @IsInt()
  maxRecurringTimeSlotsPerDay?: number;
  @Field(() => Int, {nullable:true}) @ValidateIf((_,v)=>v!==undefined) @IsInt()
  scheduleConflictBufferMinutes?: number;
  @Field(() => Int, {nullable:true}) @ValidateIf((_,v)=>v!==undefined) @IsNumber({},numeric)
  recurringPassengerPriorityMinutes?: number;
  @Field({nullable:true}) @ValidateIf((_,v)=>v!==undefined) @IsString({message:'Giờ kiểm tra lịch không hợp lệ.'})
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {message:'Nhập giờ theo định dạng HH:mm.'})
  recurringDriverCheckLocalTime?: string;
  @Field(() => Int, {nullable:true}) @ValidateIf((_,v)=>v!==undefined) @IsNumber({},numeric)
  recurringDriverReminderLeadMinutes?: number;
  @Field(() => Int, {nullable:true}) @ValidateIf((_,v)=>v!==undefined) @IsNumber({},numeric)
  recurringDriverReminderExpiryMinutes?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  tripEditCutoffMinutes?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  walletMinPublicationBalanceVnd?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  walletMinWithdrawalVnd?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  tripScheduleChangeToleranceMinutes?: number;
  @Field(() => Float, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 }, numeric)
  platformFeePercent?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsInt(numeric)
  bookingPickupSurchargeVnd?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsInt(numeric)
  repeatPassengerDiscountMaxPercent?: number;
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
  @IsInt(numeric)
  defaultSearchTimeWindowMinutes?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsInt(numeric)
  bestMatchRadiusMeters?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsInt(numeric)
  meetingStopSuggestionLimit?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsInt(numeric)
  searchTripLimit?: number;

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
  activeUploadSeconds?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  activeStationarySeconds?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  activeViewerPollSeconds?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  activeGpsMaxAgeSeconds?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  activeGpsFutureSkewSeconds?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  activeGpsAccuracyMeters?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  activeProximityMeters?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  activeOffRouteMeters?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsNumber({}, numeric)
  activePassedPickupMeters?: number;

  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsInt(numeric)
  bookingChatSendGraceMinutes?: number;

  @Field(() => Int, { nullable: true })
  @ValidateIf((_, v) => v !== undefined)
  @IsInt(numeric)
  chatMessageRetentionDays?: number;
}
