import { Field, Float, Int, ObjectType } from "@nestjs/graphql";
@ObjectType()
export class AppSettings {
  @Field(() => Int) scheduleConflictBufferMinutes: number;
  @Field(() => Int) maxRecurringTimeSlotsPerDay: number;
  @Field(() => Int) recurringPassengerPriorityMinutes: number;
  @Field() recurringDriverCheckLocalTime: string;
  @Field(() => Int) recurringDriverReminderLeadMinutes: number;
  @Field(() => Int) recurringDriverReminderExpiryMinutes: number;
  @Field(() => Int) tripEditCutoffMinutes: number;
  @Field(() => Int) walletMinPublicationBalanceVnd: number;
  @Field(() => Int) walletMinWithdrawalVnd: number;
  @Field(() => Int) tripScheduleChangeToleranceMinutes: number;
  @Field(() => Int) repeatPassengerDiscountMaxPercent: number;
  @Field(() => Int) bookingPickupSurchargeVnd: number;
  @Field(() => Float) platformFeePercent: number;
  @Field(() => Float) minCostPerKm: number;
  @Field(() => Float) maxCostPerKm: number;
  @Field(() => Int) defaultSearchRadiusMeters: number;
  @Field(() => Int) defaultSearchTimeWindowMinutes: number;
  @Field(() => Int) meetingStopSuggestionLimit: number;
  @Field(() => Int) searchTripLimit: number;
  @Field(() => Int) bestMatchRadiusMeters: number;
  @Field(() => Int) maxSearchRadiusMeters: number;
  @Field(() => Int) minDepartureLeadMinutes: number;
  @Field(() => Int) maxWaypointDistanceMeters: number;
  @Field(() => Int) maxStopWaitMinutes: number;
  @Field(() => Int) activeUploadSeconds: number;
  @Field(() => Int) activeStationarySeconds: number;
  @Field(() => Int) activeViewerPollSeconds: number;
  @Field(() => Int) activeGpsMaxAgeSeconds: number;
  @Field(() => Int) activeGpsFutureSkewSeconds: number;
  @Field(() => Int) activeGpsAccuracyMeters: number;
  @Field(() => Int) activeProximityMeters: number;
  @Field(() => Int) activeOffRouteMeters: number;
  @Field(() => Int) activePassedPickupMeters: number;
  @Field(() => Int) bookingChatSendGraceMinutes: number;
  @Field(() => Int) chatMessageRetentionDays: number;
}
