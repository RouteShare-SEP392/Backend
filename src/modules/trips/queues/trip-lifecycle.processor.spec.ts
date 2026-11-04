jest.mock("@nestjs/bullmq", () => ({
  Processor: () => () => {},
  WorkerHost: class {
    process() {}
  },
  InjectQueue: () => () => {},
}));
import { TripLifecycleProcessor } from "./trip-lifecycle.processor";
import {
  JOB_TRIP_DEPARTURE_REMINDER,
  JOB_TRIP_NO_SHOW_CHECK,
  JOB_TRIP_LIFECYCLE_RECOVERY,
} from "./trip-lifecycle.constants";
import { TripStatus } from "../enums/trip-status.enum";
function setup() {
  const findOne = jest.fn();
  const manager = {
    findOne,
    find: jest.fn(async () => (await findOne())?.stops ?? []),
  };
  const db = {
    getRepository: () => ({ findOne }),
    transaction: jest.fn(async (cb) => cb(manager)),
  };
  const delivery = {
    persist: jest.fn(async () => []),
    enqueueCreated: jest.fn(),
  };
  const noShow = { check: jest.fn(), recover: jest.fn() };
  const processor = new TripLifecycleProcessor(
    db as never,
    delivery as never,
    noShow as never,
  );
  return { processor, db, delivery, noShow, findOne };
}
it("delegates no-show and recovery jobs to the same transaction service", async () => {
  const ctx = setup();
  await ctx.processor.process({
    name: JOB_TRIP_NO_SHOW_CHECK,
    data: { tripId: "trip" },
  } as never);
  await ctx.processor.process({
    name: JOB_TRIP_LIFECYCLE_RECOVERY,
    data: {},
  } as never);
  expect(ctx.noShow.check).toHaveBeenCalledWith("trip");
  expect(ctx.noShow.recover).toHaveBeenCalledTimes(1);
});
it("persists reminders for published trips before departure", async () => {
  const ctx = setup();
  ctx.findOne.mockResolvedValue({
    id: "trip",
    driverId: "driver",
    departureTime: new Date(Date.now() + 60000),
    status: TripStatus.PUBLISHED,
    stops: [
      { sequenceOrder: 1, stopName: "Origin" },
      { sequenceOrder: 2, stopName: "Destination" },
    ],
  });
  await ctx.processor.process({
    name: JOB_TRIP_DEPARTURE_REMINDER,
    data: { tripId: "trip" },
  } as never);
  expect(ctx.delivery.persist).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      type: "trip.departure.reminder",
      messages: [
        expect.objectContaining({
          body: expect.stringContaining("Origin → Destination"),
        }),
      ],
    }),
  );
  expect(ctx.delivery.enqueueCreated).toHaveBeenCalledTimes(1);
});
it.each([TripStatus.PUBLISHED, TripStatus.IN_PROGRESS])(
  "does not send stale or started-trip reminders (%s)",
  async (status) => {
    const ctx = setup();
    ctx.findOne.mockResolvedValue({
      id: "trip",
      departureTime: new Date(Date.now() - 60000),
      status,
    });
    await ctx.processor.handleDepartureReminder({
      tripId: "trip",
      driverId: "driver",
    });
    expect(ctx.delivery.persist).not.toHaveBeenCalled();
  },
);

it("ignores an old revision after retiming and never sends its old reminder", async () => {
  const ctx = setup();
  ctx.findOne.mockResolvedValue({
    id: "trip",
    revision: 2,
    status: TripStatus.PUBLISHED,
    departureTime: new Date(Date.now() + 60000),
  });
  await ctx.processor.handleDepartureReminder({
    tripId: "trip",
    driverId: "driver",
    revision: 1,
  });
  expect(ctx.delivery.persist).not.toHaveBeenCalled();
});
