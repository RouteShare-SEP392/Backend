import { resolveSettings, SETTINGS_REGISTRY } from "./settings.registry";
describe("typed effective settings", () => {
  it("defaults each missing row, including the stop limit", () => {
    expect(resolveSettings([])).toEqual({
      minCostPerKm: 800,
      maxCostPerKm: 2500,
      defaultSearchRadiusMeters: 5000,
      maxSearchRadiusMeters: 5000,
      minDepartureLeadMinutes: 15,
      maxStopWaitMinutes: 30,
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
  it("has exactly five configurable fields and a fixed search ceiling", () => {
    expect(Object.keys(SETTINGS_REGISTRY)).toHaveLength(5);
  });
});
