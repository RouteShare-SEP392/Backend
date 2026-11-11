import { TripChangeItineraryService } from "./trip-change-itinerary.service";
import { TripChangeEffectsService } from "./trip-change-effects.service";
import { TripChangeService } from "./trip-change.service";
import { Trip } from "../../entities/trip.entity";
import { TripChange } from "../../entities/trip-change.entity";
import { Booking } from "../../../bookings/entities/booking.entity";
import { BookingStatus } from "../../../bookings/enums/booking-status.enum";
import { TripStatus } from "../../enums/trip-status.enum";
jest.mock("@nestjs/bullmq", () => ({ InjectQueue: () => () => {} }));
function setup(boarded = false) {
  const trip: any = {
    id: "t",
    driverId: "d",
    vehicleId: "v",
    revision: 1,
    status: TripStatus.IN_PROGRESS,
    departureTime: new Date("2026-11-05T01:00:00Z"),
  };
  const booking: any = {
    id: "b",
    tripId: "t",
    passengerId: "p",
    status: BookingStatus.CONFIRMED,
    transitionVersion: 1,
    plannedPickupTime: new Date("2026-11-05T01:10:00Z"),
    pickupLabel: "A",
    dropoffLabel: "B",
    seatsBooked: 1,
  };
  const manager: any = {
    query: jest.fn(async (sql) =>
      sql.includes("booking_stop_events")
        ? boarded
          ? [{ id: "board" }]
          : []
        : (sql.includes("clock_timestamp") && !sql.includes("recurring_trip_enrollment_occurrences"))
          ? [{ now: new Date("2026-11-05T01:05:00Z") }]
          : [],
    ),
    findOne: jest.fn(async (entity) => (entity === Trip ? trip : null)),
    find: jest.fn(async (entity) => (entity === Booking ? [booking] : [])),
    save: jest.fn(async (_, data) => ({ id: "operation", ...data })),
    create: jest.fn((_, data) => data),
  };
  const delivery: any = {
    persist: jest.fn(async () => [{ id: "n" }]),
    enqueueCreated: jest.fn().mockResolvedValue(undefined),
  };
  const db: any = { transaction: jest.fn(async (fn) => fn(manager)) };
  const itinerary = new TripChangeItineraryService(db, {} as any, {} as any);
  const effects = new TripChangeEffectsService(delivery, {
    evalStrict: jest.fn(),
  } as any);
  const service = new TripChangeService(
    db,
    { lockResources: jest.fn() } as any,
    {} as any,
    itinerary,
    {} as any,
    delivery,
    effects,
    { scheduleTripLifecycleJobs: jest.fn() } as any,
  );
  const input = {
    tripId: "t",
    expectedRevision: 1,
    clientRequestId: "key",
    explanation: "Tài xế có việc đột xuất",
  };
  return { service, input, manager, trip, booking, delivery, db, itinerary };
}
test("cancels an active trip before BOARD and notifies both participants atomically", async () => {
  const { service, input, manager, trip, booking, delivery } = setup();
  await service.cancelTrip("d", input);
  expect(trip.status).toBe(TripStatus.CANCELLED);
  expect(booking.status).toBe(BookingStatus.CANCELLED);
  expect(booking.cancellationReasonCode).toBe("DRIVER_CANCELLED");
  expect(manager.save.mock.calls.some((c) => c[0] === TripChange)).toBe(true);
  expect(
    delivery.persist.mock.calls.some(
      (c) => c[1].bookingId === "b" && c[1].messages.length === 2,
    ),
  ).toBe(true);
});
test("historical BOARD prevents ordinary cancellation even if nobody is currently aboard", async () => {
  const { service, input, manager, delivery } = setup(true);
  await expect(service.cancelTrip("d", input)).rejects.toThrow();
  expect(manager.save).not.toHaveBeenCalled();
  expect(delivery.persist).not.toHaveBeenCalled();
});
test("wrong owner or stale revision cannot cancel", async () => {
  const a = setup();
  await expect(a.service.cancelTrip("other", a.input)).rejects.toThrow();
  const b = setup();
  await expect(
    b.service.cancelTrip("d", { ...b.input, expectedRevision: 2 }),
  ).rejects.toThrow();
  expect(b.manager.save).not.toHaveBeenCalled();
});

function editable() {
  const ctx = setup();
  ctx.trip.status = TripStatus.PUBLISHED;
  ctx.trip.originalDepartureTime = new Date(ctx.trip.departureTime);
  ctx.trip.estimatedArrivalTime = new Date("2026-11-05T02:00:00Z");
  ctx.trip.pricing = { baseCostPerKm: 1200 };
  ctx.trip.totalSeatsOffered = 3;
  ctx.trip.isInstantBooking = false;
  ctx.booking.plannedDropoffTime = new Date("2026-11-05T01:50:00Z");
  const policy = {
    tripScheduleChangeToleranceMinutes: 30,
    tripEditCutoffMinutes: 30,
  };
  let now = new Date("2026-11-05T00:00:00Z");
  const query = ctx.manager.query.getMockImplementation();
  ctx.manager.query.mockImplementation(async (sql, ...args) =>
    (sql.includes("clock_timestamp") && !sql.includes("recurring_trip_enrollment_occurrences")) ? [{ now }] : query(sql, ...args),
  );
  const prepared: any = {
    ownerId: "d",
    input: {
      vehicleId: "v",
      totalSeatsOffered: 3,
      costPerKm: 1200,
      isInstantBooking: false,
      departureTime: ctx.trip.departureTime,
    },
    departureDate: ctx.trip.departureTime,
    arrivalDate: ctx.trip.estimatedArrivalTime,
    route: {},
    schedule: {
      stops: [],
      estimatedArrivalTime: ctx.trip.estimatedArrivalTime,
    },
  };
  jest.spyOn(ctx.itinerary, "preparedFromTrip").mockResolvedValue(prepared);
  (ctx.service as any).trips = {
    findTripById: jest.fn(async () => ctx.trip),
  };
  (ctx.itinerary as any).settings = {
    getAppSettings: jest.fn(async () => policy),
  };
  (ctx.service as any).publication = {
    assertReady: jest.fn(async () => policy),
    write: jest.fn(async () => ({
      ...ctx.trip,
      id: "new",
      revision: 1,
      status: TripStatus.PUBLISHED,
    })),
  };
  ctx.db.getRepository = () => ({ findOne: jest.fn(async () => null) });
  ctx.manager.update = jest.fn();
  return {
    ...ctx,
    policy,
    setNow: (value: string) => {
      now = new Date(value);
    },
  };
}
test("retiming preserves accepted appointment and expires already-due pending requests", async () => {
  const ctx = editable();
  ctx.booking.status = BookingStatus.PENDING;
  ctx.booking.expiresAt = new Date("2026-11-05T00:00:00Z");
  const change = {
    tripId: "t",
    expectedRevision: 1,
    departureTime: new Date("2026-11-05T01:20:00Z"),
  };
  const preview = await ctx.service.previewTripChange("d", change);
  await ctx.service.changeTrip("d", {
    ...change,
    clientRequestId: "k2",
    previewFingerprint: preview.previewFingerprint,
  });
  expect(ctx.booking.status).toBe(BookingStatus.EXPIRED);
  expect(ctx.booking.plannedPickupTime.toISOString()).toBe(
    "2026-11-05T01:10:00.000Z",
  );
  expect(ctx.trip.originalDepartureTime.toISOString()).toBe(
    "2026-11-05T01:00:00.000Z",
  );
});
test("retiming confirmed bookings keeps their own baseline and changes current appointment", async () => {
  const ctx = editable();
  ctx.booking.originalAcceptedPickupTime = new Date("2026-11-05T01:08:00Z");
  const change = {
    tripId: "t",
    expectedRevision: 1,
    departureTime: new Date("2026-11-05T01:20:00Z"),
  };
  const preview = await ctx.service.previewTripChange("d", change);
  await ctx.service.changeTrip("d", {
    ...change,
    clientRequestId: "k2",
    previewFingerprint: preview.previewFingerprint,
  });
  expect(ctx.booking.plannedPickupTime.toISOString()).toBe(
    "2026-11-05T01:30:00.000Z",
  );
  expect(ctx.booking.originalAcceptedPickupTime.toISOString()).toBe(
    "2026-11-05T01:08:00.000Z",
  );
});
test("over-tolerance requires explicit replacement consent and then cancels old bookings", async () => {
  const ctx = editable();
  const change = {
    tripId: "t",
    expectedRevision: 1,
    departureTime: new Date("2026-11-05T01:31:00Z"),
  };
  const preview = await ctx.service.previewTripChange("d", change);
  expect(preview.requiresReplacement).toBe(true);
  await expect(
    ctx.service.changeTrip("d", {
      ...change,
      clientRequestId: "k2",
      previewFingerprint: preview.previewFingerprint,
    }),
  ).rejects.toThrow();
  expect(ctx.booking.status).toBe(BookingStatus.CONFIRMED);
  const result = await ctx.service.changeTrip("d", {
    ...change,
    clientRequestId: "k2",
    previewFingerprint: preview.previewFingerprint,
    confirmReplacement: true,
  });
  expect(result.replacementTripId).toBe("new");
  expect(ctx.booking.cancellationReasonCode).toBe("DRIVER_SCHEDULE_CHANGED");
});

test.each(["2026-11-05T00:30:00Z", "2026-11-05T00:30:00.001Z"])(
  "blocks preview at/after the edit cutoff without bookings: %s",
  async (now) => {
    const ctx = editable();
    ctx.setNow(now);
    ctx.manager.find.mockResolvedValue([]);
    await expect(
      ctx.service.previewTripChange("d", {
        tripId: "t",
        expectedRevision: 1,
        departureTime: new Date("2026-11-05T01:20:00Z"),
      }),
    ).rejects.toThrow("hạn chỉnh sửa");
    expect(ctx.manager.save).not.toHaveBeenCalled();
    expect(ctx.delivery.persist).not.toHaveBeenCalled();
  },
);
test("allows preview one millisecond before the configured cutoff", async () => {
  const ctx = editable();
  ctx.policy.tripEditCutoffMinutes = 45;
  ctx.setNow("2026-11-05T00:14:59.999Z");
  await expect(
    ctx.service.previewTripChange("d", {
      tripId: "t",
      expectedRevision: 1,
      departureTime: new Date("2026-11-05T01:20:00Z"),
    }),
  ).resolves.toBeDefined();
});
test("does not move the departure into the cutoff window", async () => {
  const ctx = editable();
  await expect(
    ctx.service.previewTripChange("d", {
      tripId: "t",
      expectedRevision: 1,
      departureTime: new Date("2026-11-05T00:30:00Z"),
    }),
  ).rejects.toThrow("hạn chỉnh sửa");
});
test("rechecks the edit deadline when confirming an earlier valid preview", async () => {
  const ctx = editable();
  const input = {
    tripId: "t",
    expectedRevision: 1,
    departureTime: new Date("2026-11-05T01:20:00Z"),
  };
  const preview = await ctx.service.previewTripChange("d", input);
  ctx.setNow("2026-11-05T00:30:00Z");
  await expect(
    ctx.service.changeTrip("d", {
      ...input,
      clientRequestId: "late",
      previewFingerprint: preview.previewFingerprint,
    }),
  ).rejects.toThrow("hạn chỉnh sửa");
  expect(ctx.manager.save).not.toHaveBeenCalled();
  expect(ctx.delivery.persist).not.toHaveBeenCalled();
  expect(ctx.delivery.enqueueCreated).not.toHaveBeenCalled();
});

test("returns a committed idempotent change after the edit deadline without new notices", async () => {
  const ctx = editable();
  const input = {
    tripId: "t",
    expectedRevision: 1,
    departureTime: new Date("2026-11-05T01:20:00Z"),
  };
  const preview = await ctx.service.previewTripChange("d", input);
  const command = {
    ...input,
    clientRequestId: "retry",
    previewFingerprint: preview.previewFingerprint,
  };
  const result = await ctx.service.changeTrip("d", command);
  const record = ctx.manager.save.mock.calls.find(
    (c) => c[0] === TripChange,
  )[1];
  ctx.db.getRepository = () => ({
    findOne: jest.fn(async () => ({ id: "operation", ...record })),
  });
  ctx.setNow("2026-11-05T01:00:00Z");
  ctx.delivery.persist.mockClear();
  await expect(ctx.service.changeTrip("d", command)).resolves.toEqual(result);
  expect(ctx.delivery.persist).not.toHaveBeenCalled();
});
