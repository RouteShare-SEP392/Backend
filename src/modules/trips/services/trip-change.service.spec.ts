import { TripChangeService } from "./trip-change.service";
import { Trip } from "../entities/trip.entity";
import { TripChange } from "../entities/trip-change.entity";
import { Booking } from "../../bookings/entities/booking.entity";
import { BookingStatus } from "../../bookings/enums/booking-status.enum";
import { TripStatus } from "../enums/trip-status.enum";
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
        : sql.includes("clock_timestamp")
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
  const service = new TripChangeService(
    db,
    { lockResources: jest.fn() } as any,
    {} as any,
    {} as any,
    {} as any,
    delivery,
    { evalStrict: jest.fn() } as any,
  );
  const input = {
    tripId: "t",
    expectedRevision: 1,
    clientRequestId: "key",
    explanation: "Tài xế có việc đột xuất",
  };
  return { service, input, manager, trip, booking, delivery, db };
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

