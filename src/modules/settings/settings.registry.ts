import { MATCHING } from '../../core/route-matching.config';
import { BadRequestException } from "@nestjs/common";
export const SETTINGS_REGISTRY = {
  scheduleConflictBufferMinutes: {key:'trip.schedule_conflict_buffer_minutes',defaultValue:30,min:0,max:2147483647,integer:true},
  maxRecurringTimeSlotsPerDay: {key:'recurring.max_time_slots_per_day',defaultValue:6,min:1,max:2147483647,integer:true},
  recurringPassengerPriorityMinutes: {key: 'recurring.passenger_priority_minutes',defaultValue:360,min:1,max:2147483647,integer:true},
  recurringDriverCheckLocalTime: {key:'recurring.driver_check_local_time',defaultValue:'18:00'},
  recurringDriverReminderLeadMinutes: {key:'recurring.driver_reminder_lead_minutes',defaultValue:2880,min:1,max:10080,integer:true},
  recurringDriverReminderExpiryMinutes: {key:'recurring.driver_reminder_expiry_minutes',defaultValue:2880,min:1,max:10080,integer:true},
  walletMinPublicationBalanceVnd: {
    key: "wallet.min_publication_balance_vnd",
    defaultValue: 50000,
    min: 0,
    max: 2147483647,
    integer: true,
  },
  walletMinWithdrawalVnd: {
    key: "wallet.min_withdrawal_vnd",
    defaultValue: 10000,
    min: 1,
    max: 2147483647,
    integer: true,
  },
  tripEditCutoffMinutes: {
    key: "trip.edit_cutoff_minutes",
    defaultValue: 30,
    min: 0,
    max: 2147483647,
    integer: true,
  },
  tripScheduleChangeToleranceMinutes: {
    key: "trip.schedule_change_tolerance_minutes",
    defaultValue: 30,
    min: 0,
    max: 2147483647,
    integer: true,
  },
  repeatPassengerDiscountMaxPercent: {
    key: "repeat_passenger_discount_max_percent",
    defaultValue: 30,
    min: 5,
    max: 100,
    integer: true,
  },
  bookingPickupSurchargeVnd: {
    key: "booking_pickup_surcharge_vnd",
    defaultValue: 2000,
    min: 0,
    max: 2147483647,
    integer: true,
  },
  platformFeePercent: {
    key: "platform_fee_percent",
    defaultValue: 10,
    min: 0,
    max: 100,
    integer: false,
  },
  minCostPerKm: {
    key: "min_cost_per_km",
    defaultValue: 800,
    min: Number.MIN_VALUE,
    max: Number.MAX_SAFE_INTEGER,
    integer: false,
  },
  maxCostPerKm: {
    key: "max_cost_per_km",
    defaultValue: 2500,
    min: Number.MIN_VALUE,
    max: Number.MAX_SAFE_INTEGER,
    integer: false,
  },
  defaultSearchRadiusMeters: {
    key: "default_search_radius_meters",
    defaultValue: 5000,
    min: 500,
    max: 5000,
    integer: true,
  },
  defaultSearchTimeWindowMinutes: {
    key: "trip.search_time_window_minutes",
    defaultValue: 60,
    min: 15,
    max: 360,
    integer: true,
  },
  meetingStopSuggestionLimit: { key: "trip.search_meeting_stop_suggestion_limit", defaultValue: 3, min: 1, max: 6, integer: true },
  searchTripLimit: { key: "trip.search_trip_limit", defaultValue: 100, min: 1, max: 100, integer: true },
  bestMatchRadiusMeters: {
    key: "trip.search_best_match_radius_meters",
    defaultValue: 2000,
    min: 500,
    max: 5000,
    integer: true,
  },
  minDepartureLeadMinutes: {
    key: "min_departure_lead_minutes",
    defaultValue: 15,
    min: 1,
    max: 1440,
    integer: true,
  },
  maxWaypointDistanceMeters: {
    key: "trip.max_waypoint_distance_meters",
    defaultValue: 1000,
    min: 100,
    max: 5000,
    integer: true,
  },
  maxStopWaitMinutes: {
    key: "trip.max_stop_wait_minutes",
    defaultValue: 30,
    min: 1,
    max: 1440,
    integer: true,
  },
  activeUploadSeconds: {
    key: "active.upload_seconds",
    defaultValue: 5,
    min: 5,
    max: 60,
    integer: true,
  },
  activeStationarySeconds: {
    key: "active.stationary_seconds",
    defaultValue: 15,
    min: 5,
    max: 60,
    integer: true,
  },
  activeViewerPollSeconds: {
    key: "active.viewer_poll_seconds",
    defaultValue: 5,
    min: 5,
    max: 60,
    integer: true,
  },
  activeGpsMaxAgeSeconds: {
    key: "active.gps_max_age_seconds",
    defaultValue: 30,
    min: 10,
    max: 120,
    integer: true,
  },
  activeGpsFutureSkewSeconds: {
    key: "active.gps_future_skew_seconds",
    defaultValue: 5,
    min: 1,
    max: 10,
    integer: true,
  },
  activeGpsAccuracyMeters: {
    key: "active.gps_accuracy_meters",
    defaultValue: 50,
    min: 5,
    max: 100,
    integer: true,
  },
  activeProximityMeters: {
    key: "active.proximity_meters",
    defaultValue: 150,
    min: 50,
    max: 500,
    integer: true,
  },
  activeOffRouteMeters: {
    key: "active.off_route_meters",
    defaultValue: 100,
    min: 50,
    max: 500,
    integer: true,
  },
  bookingChatSendGraceMinutes: {
    key: "chat.booking_send_grace_minutes",
    defaultValue: 120,
    min: 0,
    max: 2147483647,
    integer: true,
  },
  chatMessageRetentionDays: {
    key: "chat.message_retention_days",
    defaultValue: 30,
    min: 1,
    max: 10000,
    integer: true,
  },
  activePassedPickupMeters: {
    key: "active.passed_pickup_meters",
    defaultValue: 100,
    min: 50,
    max: 500,
    integer: true,
  },
} as const;
export type SettingField = keyof typeof SETTINGS_REGISTRY;
export type EffectiveSettings = Record<Exclude<SettingField, "recurringDriverCheckLocalTime">, number> & {
  recurringDriverCheckLocalTime: string;
  maxSearchRadiusMeters: number;
};
export const SETTING_FIELDS = Object.keys(SETTINGS_REGISTRY) as SettingField[];
export function resolveSettings(
  rows: readonly { settingKey: string; settingValue: string }[],
): EffectiveSettings {
  const values = new Map(rows.map((row) => [row.settingKey, row.settingValue]));
  const result = { maxSearchRadiusMeters: MATCHING.maxSearchRadiusMeters } as EffectiveSettings;
  for (const field of SETTING_FIELDS) {
    if (field === 'recurringDriverCheckLocalTime') {
      const raw = values.get(SETTINGS_REGISTRY[field].key);
      const value = raw === undefined ? SETTINGS_REGISTRY[field].defaultValue : raw;
      if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
        throw new BadRequestException('Giờ kiểm tra lịch định kỳ không hợp lệ.');
      result.recurringDriverCheckLocalTime = value;
      continue;
    }
    const rule = SETTINGS_REGISTRY[field];
    const raw = values.get(rule.key);
    const value =
      raw === undefined
        ? rule.defaultValue
        : typeof raw === "string" &&
            /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw.trim())
          ? Number(raw.trim())
          : NaN;
    if (
      !Number.isFinite(value) ||
      (value < rule.min && !(field === "maxWaypointDistanceMeters" && value === 0)) ||
      value > rule.max ||
      (rule.integer && !Number.isInteger(value)) ||
      (field === "repeatPassengerDiscountMaxPercent" && value % 5 !== 0) ||
      (field === "platformFeePercent" &&
        Math.abs(value * 100 - Math.round(value * 100)) > 1e-7)
    ) {
      throw new BadRequestException(
        "Cấu hình hệ thống không hợp lệ. Vui lòng liên hệ quản trị viên.",
      );
    }
    result[field] = value;
  }
  if (result.minCostPerKm > result.maxCostPerKm)
    throw new BadRequestException("Giá sàn không được lớn hơn giá trần.");
  if (
    result.activeStationarySeconds < result.activeUploadSeconds ||
    result.activeGpsMaxAgeSeconds <= result.activeStationarySeconds ||
    result.activeOffRouteMeters < result.activeGpsAccuracyMeters ||
    result.activeProximityMeters < result.activeGpsAccuracyMeters
  )
    throw new BadRequestException(
      "Cấu hình theo dõi chuyến đi không nhất quán.",
    );
  return result;
}
