import { BadRequestException } from "@nestjs/common";
export const SETTINGS_REGISTRY = {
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
  minDepartureLeadMinutes: {
    key: "min_departure_lead_minutes",
    defaultValue: 15,
    min: 1,
    max: 1440,
    integer: true,
  },
  maxWaypointDistanceMeters: {
    key: "trip.max_waypoint_distance_meters",
    defaultValue: 1000, min: 100, max: 5000, integer: true,
  },
  maxStopWaitMinutes: {
    key: "trip.max_stop_wait_minutes",
    defaultValue: 30,
    min: 1,
    max: 1440,
    integer: true,
  },
  /** 1 = bật xếp hạng tìm chuyến theo hành vi hành khách */
  behaviorSearchEnabled: {
    key: "search.behavior_enabled",
    defaultValue: 1,
    min: 0,
    max: 1,
    integer: true,
  },
  /** Số booking gần nhất dùng để học (tối đa 20) */
  behaviorSearchHistoryLimit: {
    key: "search.behavior_history_limit",
    defaultValue: 20,
    min: 1,
    max: 20,
    integer: true,
  },
} as const;
export type SettingField = keyof typeof SETTINGS_REGISTRY;
export type EffectiveSettings = Record<SettingField, number> & {
  maxSearchRadiusMeters: number;
};
export const SETTING_FIELDS = Object.keys(SETTINGS_REGISTRY) as SettingField[];
export function resolveSettings(
  rows: readonly { settingKey: string; settingValue: string }[],
): EffectiveSettings {
  const values = new Map(rows.map((row) => [row.settingKey, row.settingValue]));
  const result = { maxSearchRadiusMeters: 5000 } as EffectiveSettings;
  for (const field of SETTING_FIELDS) {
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
      value < rule.min ||
      value > rule.max ||
      (rule.integer && !Number.isInteger(value))
    ) {
      throw new BadRequestException(
        "Cấu hình hệ thống không hợp lệ. Vui lòng liên hệ quản trị viên.",
      );
    }
    result[field] = value;
  }
  if (result.minCostPerKm > result.maxCostPerKm)
    throw new BadRequestException("Giá sàn không được lớn hơn giá trần.");
  return result;
}
