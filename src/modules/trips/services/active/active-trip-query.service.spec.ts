import { ActiveTripQueryService } from "./active-trip-query.service";
it("does not read Redis for pending, closed or unrelated passengers", async () => {
  const db = { query: jest.fn(async () => []) };
  const redis = { getJsonStrict: jest.fn() };
  const service = new ActiveTripQueryService(
    db as never,
    redis as never,
    {} as never,
    {} as never,
  );
  await expect(service.getView("stranger", "trip")).rejects.toThrow();
  expect(redis.getJsonStrict).not.toHaveBeenCalled();
});
it("returns no active rows for a caller without their own active trip", async () => {
  const service = new ActiveTripQueryService(
    { query: async () => [] } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  expect(await service.myActiveTrips("user")).toEqual([]);
});

it("filters passenger view to their segment and never includes other passenger identities", async () => {
  const db = {
    query: async () => [
      {
        id: "trip",
        driver_id: "driver",
        status: "IN_PROGRESS",
        vehicle_type: "MOTORBIKE",
        booking_id: "mine",
      },
    ],
  };
  const m = (
    id: string,
    bookingId: string,
    routeMeters: number,
    type = "PICKUP",
  ) => ({
    id,
    bookingId,
    routeMeters,
    type,
    label: id,
    latitude: 10,
    longitude: 106,
    passengerName: "Private name",
    passengerPhone: "0901234567",
    passengerAvatarUrl: "private-avatar",
  });
  const itinerary = {
    legs: async () => [],
    milestones: async () => [
      m("mine-p", "mine", 100),
      m("other", "other", 150),
      m("rest", "", 180, "REST"),
      m("mine-d", "mine", 200, "DROPOFF"),
      m("rest-after", "", 250, "REST"),
    ],
  };
  const service = new ActiveTripQueryService(
    db as never,
    { getJsonStrict: async () => null } as never,
    { getAppSettings: async () => ({ activeGpsMaxAgeSeconds: 30 }) } as never,
    itinerary as never,
  );
  const view = await service.getView("passenger", "trip", "mine");
  expect(view.vehicleType).toBe("MOTORBIKE");
  expect(view.milestones.map((m) => m.id)).toEqual([
    "mine-p",
    "rest",
    "mine-d",
  ]);
  expect(view.milestones.every((m) => !m.passengerName)).toBe(true);
  expect(
    view.milestones.every((m) => !m.passengerPhone && !m.passengerAvatarUrl),
  ).toBe(true);
  expect(view.pendingCount).toBe(0);
});
it("enriches only the authorized driver view with batched passenger contacts", async () => {
  const contacts = {
    load: jest.fn(
      async () =>
        new Map([
          [
            "booking",
            {
              passengerPhone: "0901234567",
              passengerAvatarUrl: "signed-avatar",
            },
          ],
        ]),
    ),
  };
  const milestone = {
    id: "pickup",
    bookingId: "booking",
    type: "PICKUP",
    label: "FPT",
    latitude: 10,
    longitude: 106,
    routeMeters: 100,
  };
  const service = new ActiveTripQueryService(
    {
      query: async (sql: string) =>
        sql.includes("clock_timestamp()")
          ? [{ id: "trip", driver_id: "driver", status: "IN_PROGRESS" }]
          : [{ n: 0 }],
    } as never,
    { getJsonStrict: async () => null } as never,
    { getAppSettings: async () => ({ activeGpsMaxAgeSeconds: 30 }) } as never,
    { legs: async () => [], milestones: async () => [milestone] } as never,
    contacts as never,
  );
  const result = await service.getView("driver", "trip");
  expect(contacts.load).toHaveBeenCalledWith("driver", "trip", ["booking"]);
  expect(result.milestones[0]).toMatchObject({
    passengerPhone: "0901234567",
    passengerAvatarUrl: "signed-avatar",
  });
});

for (const driver of [true, false]) {
  it(`clips remaining ${driver ? "driver" : "passenger"} route using validated progress`, async () => {
    const progress = {
      quality: "USABLE",
      routeLegId: "leg",
      fraction: 0.4,
      routeMeters: 40,
      latitude: 10,
      longitude: 106,
      accuracyMeters: 5,
      sampledAt: new Date(),
      receivedAt: new Date(),
      sampleSequence: 1,
    };
    const query = jest.fn(async (sql: string, _params?: unknown[]) => {
      if (sql.includes("clock_timestamp()"))
        return [
          {
            id: "trip",
            driver_id: "driver",
            booking_id: "mine",
            status: "IN_PROGRESS",
            route_polyline: "full",
          },
        ];
      if (sql.includes("ST_AsEncodedPolyline"))
        return [{ polyline: "remaining" }];
      return [{ n: 0 }];
    });
    const service = new ActiveTripQueryService(
      { query } as never,
      { getJsonStrict: async () => progress } as never,
      {
        getAppSettings: async () => ({
          activeGpsMaxAgeSeconds: 30,
          activeGpsFutureSkewSeconds: 5,
        }),
      } as never,
      {
        legs: async () => [
          {
            id: "leg",
            sequence: 2,
            distanceMeters: 100,
            durationSeconds: 10,
            coordinates: [],
          },
        ],
        milestones: async () => [],
      } as never,
    );
    const result = await service.getView(
      driver ? "driver" : "passenger",
      "trip",
    );
    expect(result).toMatchObject({
      fullRoutePolyline: "full",
      routePolyline: "remaining",
    });
    const clip = query.mock.calls.find(([sql]) =>
      sql.includes("ST_AsEncodedPolyline"),
    )!;
    expect(clip[1]).toContain(2);
    expect(clip[1]).toContain(0.4);
    expect(clip[0]).toContain("ST_LineSubstring");
  });
}

it.each(["PICKUP", "REST"])(
  "keeps %s pending and suppresses forward guidance when GPS passes it",
  async (type) => {
    const now = new Date();
    const next = {
      id: "pending",
      type,
      routeMeters: 200,
      latitude: 10,
      longitude: 106,
    };
    const progress = {
      quality: "USABLE",
      routeMeters: 600,
      latitude: 10.004,
      longitude: 106,
      accuracyMeters: 5,
      sampledAt: now,
    };
    const query = jest.fn(async (sql: string) =>
      sql.includes("clock_timestamp()")
        ? [
            {
              id: "trip",
              driver_id: "driver",
              status: "IN_PROGRESS",
              route_polyline: "full",
              server_now: now,
            },
          ]
        : [{ n: 0 }],
    );
    const service = new ActiveTripQueryService(
      { query } as never,
      { getJsonStrict: async () => progress } as never,
      {
        getAppSettings: async () => ({
          activeGpsMaxAgeSeconds: 30,
          activeGpsFutureSkewSeconds: 5,
          activeProximityMeters: 150,
          activeGpsAccuracyMeters: 50,
        }),
      } as never,
      {
        legs: async () => [],
        milestones: async () => [
          next,
          { id: "end", type: "DESTINATION", routeMeters: 1000 },
        ],
      } as never,
    );
    const result = await service.getView("driver", "trip");
    expect(result).toMatchObject({
      nextMilestoneId: next.id,
      allowedActions: [],
      position: { latitude: progress.latitude },
      routePolyline: "",
      fullRoutePolyline: "full",
    });
    expect(result.distanceToNextMeters).toBeUndefined();
    expect(result.milestones.every((stop) => !stop.eta)).toBe(true);
    expect(
      query.mock.calls.some(([sql]) => sql.includes("ST_AsEncodedPolyline")),
    ).toBe(false);
  },
);

it("keeps an unfinished onboard rest visible just behind usable GPS", async () => {
  const progress = {
    quality: "USABLE",
    routeLegId: "leg",
    fraction: 0.515,
    routeMeters: 1030,
    latitude: 10,
    longitude: 106,
    accuracyMeters: 5,
    sampledAt: new Date(),
    receivedAt: new Date(),
    sampleSequence: 1,
  };
  const query = async (sql: string) =>
    sql.includes("clock_timestamp()")
      ? [
          {
            id: "trip",
            driver_id: "driver",
            booking_id: "mine",
            status: "IN_PROGRESS",
            pickup_trip_leg_id: "leg",
            dropoff_trip_leg_id: "leg",
            pickup_fraction: 0.25,
            dropoff_fraction: 1,
          },
        ]
      : [{ polyline: "" }];
  const service = new ActiveTripQueryService(
    { query } as never,
    { getJsonStrict: async () => progress } as never,
    {
      getAppSettings: async () => ({
        activeGpsMaxAgeSeconds: 30,
        activeGpsFutureSkewSeconds: 5,
      }),
    } as never,
    {
      legs: async () => [
        { id: "leg", sequence: 0, distanceMeters: 2000, durationSeconds: 2000 },
      ],
      milestones: async () => [
        { id: "rest", type: "REST", routeMeters: 1000, waitSeconds: 480 },
        { id: "drop", bookingId: "mine", type: "DROPOFF", routeMeters: 2000 },
      ],
    } as never,
  );
  const view = await service.getView("passenger", "trip", "mine");
  expect(view.milestones.map((m) => m.id)).toEqual(["rest", "drop"]);
});
