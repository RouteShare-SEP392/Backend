import { resolveSettings, SETTINGS_REGISTRY } from "./settings.registry";
it('provides recurring defaults and keeps a configured Vietnam clock as a string', () => {
  expect(resolveSettings([])).toMatchObject({recurringPassengerPriorityMinutes: 360, recurringDriverCheckLocalTime: '18:00', recurringDriverReminderLeadMinutes: 2880});
  expect(resolveSettings([{settingKey:'recurring.driver_check_local_time',settingValue:'00:05'}])).toMatchObject({recurringDriverCheckLocalTime: '00:05'});
});
it.each([
  ['trip.schedule_conflict_buffer_minutes','-1'], ['trip.schedule_conflict_buffer_minutes','0.5'],
  ['recurring.max_time_slots_per_day','0'], ['recurring.max_time_slots_per_day','1.5'],
  ['recurring.driver_check_local_time','24:00'], ['recurring.driver_check_local_time','8:00'],
  ['recurring.driver_check_local_time','18:60'], ['recurring.passenger_priority_minutes','0'],
  ['recurring.passenger_priority_minutes','1.5'], ['recurring.driver_reminder_lead_minutes','10081'],
])('rejects invalid recurring configuration %s=%s', (settingKey,settingValue) => {
  expect(() => resolveSettings([{settingKey,settingValue}])).toThrow();
});
describe("typed effective settings", () => {
  it("defaults each missing row, including the stop limit", () => {
    expect(resolveSettings([])).toMatchObject({
      tripScheduleChangeToleranceMinutes: 30,
      minCostPerKm: 800,
      maxCostPerKm: 2500,
      defaultSearchRadiusMeters: 5000,
      defaultSearchTimeWindowMinutes: 60,
      bestMatchRadiusMeters: 2000,
      maxSearchRadiusMeters: 5000,
      minDepartureLeadMinutes: 15,
      maxStopWaitMinutes: 30,
      maxWaypointDistanceMeters: 1000,
    });
  });
  it.each(["", " ", "800abc", "0x320", "Infinity", "NaN", "true", "-1"])(
    "rejects corrupt price %s",
    (value) => {
      expect(() =>
        resolveSettings([
          { settingKey: "min_cost_per_km", settingValue: value },
        ]),
      ).toThrow();
    },
  );
  it.each(["0", "1441", "1.5"])("rejects invalid stop minutes %s", (value) => {
    expect(() =>
      resolveSettings([
        { settingKey: "trip.max_stop_wait_minutes", settingValue: value },
      ]),
    ).toThrow();
  });
  it.each(["1", "30", "1440"])("accepts stop minute boundary %s", (value) => {
    expect(
      resolveSettings([
        { settingKey: "trip.max_stop_wait_minutes", settingValue: value },
      ]).maxStopWaitMinutes,
    ).toBe(Number(value));
  });
  it("rejects floor above ceiling", () => {
    expect(() =>
      resolveSettings([
        { settingKey: "min_cost_per_km", settingValue: "2600" },
      ]),
    ).toThrow();
  });
  it("has registered active-trip settings and a fixed search ceiling", () => {
    expect(SETTINGS_REGISTRY.activeGpsMaxAgeSeconds.defaultValue).toBe(30);
  });
});

it.each([
  ['trip.search_time_window_minutes', '14'],
  ['trip.search_time_window_minutes', '361'],
  ['trip.search_best_match_radius_meters', '499'],
  ['trip.search_best_match_radius_meters', '5001'],
])('rejects invalid search setting %s=%s', (settingKey, settingValue) => {
  expect(() => resolveSettings([{ settingKey, settingValue }])).toThrow();
});

it.each(["99", "5001", "1.5", "", "NaN"])(
  "rejects waypoint distance %s",
  (value) => {
    expect(() =>
      resolveSettings([
        {
          settingKey: "trip.max_waypoint_distance_meters",
          settingValue: value,
        },
      ]),
    ).toThrow();
  },
);
it.each(["0", "100", "1000", "5000"])("accepts waypoint distance %s", (value) => {
  expect(
    resolveSettings([
      { settingKey: "trip.max_waypoint_distance_meters", settingValue: value },
    ]).maxWaypointDistanceMeters,
  ).toBe(Number(value));
});

it("validates the per-booking platform fee default and precision", () => {
  expect(resolveSettings([]).platformFeePercent).toBe(10);
  expect(
    resolveSettings([
      { settingKey: "platform_fee_percent", settingValue: "12.25" },
    ]).platformFeePercent,
  ).toBe(12.25);
  for (const settingValue of ["-1", "101", "10.001"])
    expect(() =>
      resolveSettings([{ settingKey: "platform_fee_percent", settingValue }]),
    ).toThrow();
});

it("validates schedule tolerance as a server-owned nonnegative whole minute value", () => {
  expect(
    resolveSettings([
      {
        settingKey: "trip.schedule_change_tolerance_minutes",
        settingValue: "0",
      },
    ]).tripScheduleChangeToleranceMinutes,
  ).toBe(0);
  for (const settingValue of ["-1", "1.5", "NaN"])
    expect(() =>
      resolveSettings([
        { settingKey: "trip.schedule_change_tolerance_minutes", settingValue },
      ]),
    ).toThrow();
});

it("defaults wallet limits independently and rejects fractional VND", () => {
  expect(resolveSettings([])).toMatchObject({
    walletMinPublicationBalanceVnd: 50000,
    walletMinWithdrawalVnd: 10000,
  });
  expect(resolveSettings([
    { settingKey: "wallet.min_withdrawal_vnd", settingValue: "75000" },
  ])).toMatchObject({
    walletMinPublicationBalanceVnd: 50000,
    walletMinWithdrawalVnd: 75000,
  });
  expect(() => resolveSettings([
    { settingKey: "wallet.min_publication_balance_vnd", settingValue: "50000.5" },
  ])).toThrow();
});

it("defaults and validates the separate trip edit cutoff", () => {
  expect(resolveSettings([])).toHaveProperty("tripEditCutoffMinutes", 30);
  expect(
    resolveSettings([
      { settingKey: "trip.edit_cutoff_minutes", settingValue: "45" },
    ]),
  ).toHaveProperty("tripEditCutoffMinutes", 45);
  for (const settingValue of ["-1", "1.5", "2147483648", "bad"])
    expect(() =>
      resolveSettings([
        { settingKey: "trip.edit_cutoff_minutes", settingValue },
      ]),
    ).toThrow();
});

it("defaults the repeat passenger discount cap and accepts configured multiples of five", () => {
  expect(resolveSettings([])).toHaveProperty("repeatPassengerDiscountMaxPercent", 30);
  expect(resolveSettings([{ settingKey: "repeat_passenger_discount_max_percent", settingValue: "20" }]))
    .toHaveProperty("repeatPassengerDiscountMaxPercent", 20);
});

it.each(["4", "23", "30.5", "105"])("rejects an invalid repeat passenger discount cap of %s", (settingValue) => {
  expect(() => resolveSettings([{ settingKey: "repeat_passenger_discount_max_percent", settingValue }])).toThrow();
});

it('resolves default and configured chat durations', () => {
  expect(resolveSettings([])).toMatchObject({
    bookingChatSendGraceMinutes: 120,
    chatMessageRetentionDays: 30,
  });
  expect(resolveSettings([
    { settingKey: 'chat.booking_send_grace_minutes', settingValue: '0' },
    { settingKey: 'chat.message_retention_days', settingValue: '7' },
  ])).toMatchObject({ bookingChatSendGraceMinutes: 0, chatMessageRetentionDays: 7 });
});

it.each([
  ['chat.booking_send_grace_minutes', '-1'],
  ['chat.message_retention_days', '0'],
  ['chat.message_retention_days', '1.5'],
])('rejects invalid chat setting %s=%s', (settingKey, settingValue) => {
  expect(() => resolveSettings([{ settingKey, settingValue }])).toThrow();
});

it('limits initial suggestions per endpoint',()=>{
 const read=(settingValue:string)=>resolveSettings([{settingKey:'trip.search_meeting_stop_suggestion_limit',settingValue}]);
 expect(resolveSettings([])).toMatchObject({meetingStopSuggestionLimit:3});
 for(const v of ['1','6']) expect(read(v)).toMatchObject({meetingStopSuggestionLimit:Number(v)});
 for(const v of ['0','7','2.5']) expect(()=>read(v)).toThrow();
});
it("loads configurable trip scheduling limits", () => {
  expect(resolveSettings([
    {settingKey:"trip.schedule_conflict_buffer_minutes",settingValue:"0"},
    {settingKey:"recurring.max_time_slots_per_day",settingValue:"8"},
  ])).toMatchObject({scheduleConflictBufferMinutes:0,maxRecurringTimeSlotsPerDay:8});
});
