import { projectProgress, isUsable, hasPassed } from "./route-progress.engine";
const now = Date.parse("2026-10-23T03:00:00Z");
const policy = {
  activeGpsMaxAgeSeconds: 30,
  activeGpsFutureSkewSeconds: 5,
  activeGpsAccuracyMeters: 50,
  activeOffRouteMeters: 100,
};
const legs = [
  {
    id: "leg",
    sequence: 0,
    distanceMeters: 1100,
    durationSeconds: 100,
    coordinates: [
      [106, 10],
      [106.01, 10],
    ] as [number, number][],
  },
];
const sample = {
  latitude: 10,
  longitude: 106.005,
  accuracyMeters: 10,
  sampledAt: new Date(now),
  sampleSequence: 1,
};
it("projects saved geometry and suppresses stale, future and off-route ETA", () => {
  const p = projectProgress(legs, null, sample, policy, now);
  expect(p.quality).toBe("USABLE");
  expect(p.fraction).toBeCloseTo(0.5, 2);
  expect(isUsable(p, policy, now + 31000)).toBe(false);
  expect(
    projectProgress(
      legs,
      null,
      { ...sample, sampledAt: new Date(now + 6000) },
      policy,
      now,
    ).quality,
  ).not.toBe("USABLE");
  expect(
    projectProgress(legs, null, { ...sample, latitude: 11 }, policy, now)
      .quality,
  ).toBe("OFF_ROUTE");
});
it("requires two fresh forward samples and never calls stale samples passed", () => {
  const p = projectProgress(legs, null, sample, policy, now);
  expect(
    hasPassed({ ...p, previousRouteMeters: 350 }, 200, 100, policy, now),
  ).toBe(true);
  expect(hasPassed(p, 200, 100, policy, now)).toBe(false);
  expect(
    hasPassed(
      { ...p, previousRouteMeters: 350 },
      200,
      100,
      policy,
      now + 31000,
    ),
  ).toBe(false);
});
it("does not guess which occurrence of an overlapping loop the driver is on", () => {
  const loop = [
    {
      ...legs[0],
      coordinates: [
        [106, 10],
        [106.01, 10],
        [106, 10],
      ] as [number, number][],
    },
  ];
  expect(projectProgress(loop, null, sample, policy, now).quality).toBe(
    "AMBIGUOUS",
  );
});

it("uses the saved PostGIS geometry fraction at a bent route corner", () => {
  const route = {
    ...legs[0],
    distanceMeters: 66000,
    coordinates: [
      [106.7, 10.8],
      [106.7, 11.1],
      [107, 11.1],
    ] as [number, number][],
  };
  const p = projectProgress(
    [route],
    null,
    { ...sample, longitude: 106.7, latitude: 11.1 },
    policy,
    now,
  );
  expect(p.quality).toBe("USABLE");
  expect(p.fraction).toBeCloseTo(0.5, 8);
  expect(p.routeMeters).toBeCloseTo(33000, 3);
});
it("projects an offset GPS point with the same unscaled geometry dot product as SQL", () => {
  const route = {
    ...legs[0],
    distanceMeters: 15600,
    coordinates: [
      [106, 10],
      [106.1, 10.1],
    ] as [number, number][],
  };
  const p = projectProgress(
    [route],
    null,
    { ...sample, longitude: 106.0501, latitude: 10.0499 },
    policy,
    now,
  );
  expect(p.quality).toBe("USABLE");
  expect(p.fraction).toBeCloseTo(0.5, 8);
});
