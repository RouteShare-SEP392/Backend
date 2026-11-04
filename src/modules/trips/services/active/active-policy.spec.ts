import { resolveSettings } from "../../../settings/settings.registry";
it("supplies coherent active GPS settings and rejects stale-window contradictions", () => {
  expect(resolveSettings([])).toMatchObject({
    activeGpsMaxAgeSeconds: 30,
    activeProximityMeters: 150,
    activeViewerPollSeconds: 5,
  });
  expect(() =>
    resolveSettings([
      { settingKey: "active.stationary_seconds", settingValue: "60" },
    ]),
  ).toThrow();
});
