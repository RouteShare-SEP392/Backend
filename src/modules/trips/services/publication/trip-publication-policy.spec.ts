import { TripPublicationService } from "./trip-publication.service";
import { TripScheduleService } from "./trip-schedule.service";
import { resolveSettings } from "../../../settings/settings.registry";

function fixture() {
  const departure = new Date(Date.now() + 86400000);
  const point = (n: number) => ({
    stopName: `P${n}`,
    stopAddress: `P${n}`,
    latitude: 10 + n / 100,
    longitude: 106 + n / 100,
  });
  const vehicle = {
    id: "v",
    driverProfileId: "p",
    driverProfile: { userId: "d" },
    vehicleType: "CAR_4_SEATS",
    seatCapacity: 4,
    isActive: true,
    verificationStatus: "APPROVED",
  };
  let policy = resolveSettings([]);
  const route = {
    distanceKm: 10,
    distanceMeters: 10000,
    durationSeconds: 1200,
    durationMinutes: 20,
    polyline: "saved",
    points: [point(0), point(1), point(2)],
    legs: [0, 1].map((i) => ({
      sequenceOrder: i,
      distanceMeters: 5000,
      durationSeconds: 600,
      points: [point(i), point(i + 1)],
    })),
  };
  const routing = { computeTripRoute: jest.fn().mockResolvedValue(route) };
  const proximity = {
    validateWaypoints: jest.fn().mockResolvedValue(undefined),
  };
  const line = {
    type: "LineString",
    coordinates: [
      [106, 10],
      [106.02, 10.02],
    ],
  };
  const service = new TripPublicationService(
    { findVehicleById: async () => vehicle } as never,
    routing as never,
    { getAppSettings: async () => policy } as never,
    { resolve: async () => ({}), line: () => line } as never,
    proximity as never,
    {
      lockResources: async () => {},
      assertNoConflict: async () => {},
    } as TripScheduleService,
  );
  const manager = {
    findOne: async (entity: Function) =>
      entity.name === "DriverProfile"
        ? { id: "p", verificationStatus: "APPROVED" }
        : vehicle,
  };
  const input = {
    vehicleId: "v",
    baselineRouteId: "baseline",
    departureTime: departure,
    totalSeatsOffered: 2,
    costPerKm: 1200,
    origin: point(0),
    destination: point(2),
    waypoints: [
      {
        ...point(1),
        plannedDepartureTime: new Date(departure.getTime() + 20 * 60000),
      },
    ],
  };
  return {
    service,
    manager,
    input,
    routing,
    proximity,
    line,
    setPolicy: (patch: Partial<typeof policy>) => {
      policy = { ...policy, ...patch };
    },
  };
}

it("accepts a saved valid schedule after policy changes and rejects an actually excessive wait", async () => {
  const f = fixture();
  const saved = await f.service.prepare("d", f.input);
  f.setPolicy({ maxStopWaitMinutes: 45, maxWaypointDistanceMeters: 1500 });
  await expect(
    f.service.assertReady(f.manager as never, "d", saved),
  ).resolves.toMatchObject({ maxStopWaitMinutes: 45 });
  expect(saved.schedule.stops[1].plannedDepartureTime).toEqual(
    f.input.waypoints[0].plannedDepartureTime,
  );
  f.setPolicy({ maxStopWaitMinutes: 5 });
  await expect(
    f.service.assertReady(f.manager as never, "d", saved),
  ).rejects.toThrow("điểm dừng 1");
});

it("keeps original baseline evidence and reuses routing for metadata-only edits", async () => {
  const f = fixture();
  const saved = await f.service.prepare("d", f.input);
  expect(saved).toMatchObject({ baselineGeometry: f.line });
  f.routing.computeTripRoute.mockRejectedValue(
    new Error("Provider must not be called again"),
  );
  const revised = await Reflect.apply(f.service.prepare, f.service, [
    "d",
    { ...f.input, costPerKm: 1400, driverNotes: "Ghi chú mới" },
    saved,
  ]);
  expect(revised.route.polyline).toBe("saved");
  expect(revised.totalEstimatedFare).toBe(14000);
  expect(revised.input.driverNotes).toBe("Ghi chú mới");
});

it("revalidates a tightened corridor against the original baseline rather than the detoured route", async () => {
  const f = fixture();
  const saved = await f.service.prepare("d", f.input);
  f.setPolicy({ maxWaypointDistanceMeters: 500 });
  f.proximity.validateWaypoints.mockImplementation(
    async (_line, _points, limit) => {
      if (limit === 500) throw new Error("outside tightened corridor");
    },
  );
  await expect(
    f.service.assertReady(f.manager as never, "d", saved),
  ).rejects.toThrow("outside tightened corridor");
  expect(f.proximity.validateWaypoints).toHaveBeenLastCalledWith(
    f.line,
    f.input.waypoints,
    500,
  );
});

it("allows legacy templates under wider policy but requires baseline reconfirmation for a tighter corridor", async () => {
  const f = fixture();
  const saved = await f.service.prepare("d", f.input);
  delete saved.baselineGeometry;
  f.setPolicy({ maxWaypointDistanceMeters: 1500 });
  await expect(
    f.service.assertReady(f.manager as never, "d", saved),
  ).resolves.toBeDefined();
  f.setPolicy({ maxWaypointDistanceMeters: 500 });
  await expect(
    f.service.assertReady(f.manager as never, "d", saved),
  ).rejects.toThrow("xác nhận lại tuyến gốc");
  f.setPolicy({ maxWaypointDistanceMeters: 0 });
  await expect(
    f.service.assertReady(f.manager as never, "d", saved),
  ).resolves.toBeDefined();
  const unrestricted = { ...saved, settings: { ...saved.settings, maxWaypointDistanceMeters: 0 } };
  f.setPolicy({ maxWaypointDistanceMeters: 5000 });
  await expect(
    f.service.assertReady(f.manager as never, "d", unrestricted),
  ).rejects.toThrow("xác nhận lại tuyến gốc");
});
