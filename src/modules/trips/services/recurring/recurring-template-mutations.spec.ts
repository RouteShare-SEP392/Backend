jest.mock("../publication/trip-publication.service", () => ({
  TripPublicationService: class {},
}));
jest.mock('@nestjs/bullmq',()=>({InjectQueue:()=>()=>{}}));
jest.mock("../publication/trip-schedule.service", () => ({
  TripScheduleService: class {},
  SCHEDULE_CONFLICT_BUFFER_MINUTES: 30,
}));
jest.mock("../lifecycle/trip-lifecycle-scheduler.service", () => ({
  TripLifecycleSchedulerService: class {},
}));
import { RecurringTripsService } from "./recurring-trips.service";

function fixture() {
  const templates = new Map<string, any>(),
    changes = new Map<string, any>();
  const manager: any = {
    query: jest.fn().mockResolvedValue([]),
    findOne: async (entity: Function, { where }: any) =>
      entity.name === "RecurringTripTemplate"
        ? structuredClone(templates.get(where.id) ?? null)
        : structuredClone(
            changes.get(`${where.ownerId}:${where.clientRequestId}`) ?? null,
          ),
    create: (_entity: Function, data: any) => structuredClone(data),
    save: async (entity: Function, data: any) => {
      const saved = {
        id: data.id ?? `template-${templates.size + 1}`,
        ...data,
      };
      if (entity.name === "RecurringTripTemplate")
        templates.set(saved.id, structuredClone(saved));
      else
        changes.set(
          `${data.ownerId}:${data.clientRequestId}`,
          structuredClone(saved),
        );
      return saved;
    },
  };
  const input = {
    clientRequestId: "request-1",
    weekdays: [1, 3],
    trip: {
      departureTime: new Date(Date.now() + 86400000),
      origin: { stopName: "A" },
      destination: { stopName: "B" },
    },
  } as any;
  const publication = {
    prepare: jest.fn(async (_owner, trip) => ({
      ownerId: "d",
      input: trip,
      departureDate: trip.departureTime,
      arrivalDate: trip.departureTime,
      vehicle: { id: "v", vehicleType: "CAR_4_SEATS" },
      settings: { minDepartureLeadMinutes: 15 },
      schedule: { stops: [], estimatedArrivalTime: trip.departureTime },
    })),
    getPolicy: async () => ({ minDepartureLeadMinutes: 15 }),
  };
  const db = { manager, transaction: async (fn: any) => fn(manager) };
  const service = new RecurringTripsService(
    db as never,
    publication as never,
    {} as never,
    {} as never,
    {persist:async()=>[],enqueueCreated:async()=>{}} as never,
  );
  return { service, input, publication, templates, changes };
}

it("replays a committed create before routing and does not create a duplicate template", async () => {
  const f = fixture();
  const first = await f.service.save("d", f.input);
  f.publication.prepare.mockRejectedValue(new Error("routing unavailable"));
  expect(await f.service.save("d", f.input)).toEqual(first);
  expect(f.templates.size).toBe(1);
  expect(f.changes.size).toBe(1);
});

it("replays an update after a lost response, preserves before/after evidence and rejects conflicting reuse", async () => {
  const f = fixture();
  const first = await f.service.save("d", f.input);
  const edit = { ...f.input, clientRequestId: "request-2", weekdays: [2, 4] };
  const next = await f.service.save("d", edit, first.id, 1);
  expect(next.version).toBe(2);
  expect(await f.service.save("d", edit, first.id, 1)).toEqual(next);
  const history = f.changes.get("d:request-2");
  expect(history.beforeValues.weekdays).toEqual([1, 3]);
  expect(history.afterValues.weekdays).toEqual([2, 4]);
  expect(history.beforeValues.version).toBe(1);
  expect(await f.service.save("d", f.input)).toEqual(first);
  await expect(
    f.service.save(
      "d",
      { ...edit, clientRequestId: "stale-revision" },
      first.id,
      1,
    ),
  ).rejects.toThrow("Lịch đã thay đổi");
  await expect(
    f.service.save("d", { ...edit, weekdays: [5] }, first.id, 1),
  ).rejects.toThrow("Mã yêu cầu");
  await expect(
    f.service.save("other", { ...edit, clientRequestId: "other" }, first.id, 2),
  ).rejects.toThrow("quyền");
  expect(f.changes.size).toBe(2);
});

it("replays schedule edits and only updates future template data", async () => {
  const f = fixture();
  const first = await f.service.save("d", f.input);
  const edit = {
    templateId: first.id,
    clientRequestId: "schedule-1",
    expectedVersion: 1,
    weekdays: [5],
    localTime: "09:00",
  };
  const next = await f.service.updateSchedule("d", edit);
  expect(next).toMatchObject({ version: 2, weekdays: [5], localTime: "09:00" });
  expect(await f.service.updateSchedule("d", edit)).toEqual(next);
  expect(f.changes.size).toBe(2);
});

it("returns editable draft data only to the owner and retains the saved template identity", async () => {
  const f = fixture();
  const saved = await f.service.save("d", f.input);
  const load = () => f.service.draft("d", saved.id);
  expect(await load()).toMatchObject({
    template: { id: saved.id, version: 1 },
    trip: { origin: { stopName: "A" } },
  });
  await expect(f.service.draft("other", saved.id)).rejects.toThrow("quyền");
});
