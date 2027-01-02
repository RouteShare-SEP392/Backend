jest.mock("../publication/trip-publication.service", () => ({
  TripPublicationService: class {},
}));
jest.mock("../publication/trip-schedule.service", () => ({
  TripScheduleService: class {},
}));
jest.mock("../lifecycle/trip-lifecycle-scheduler.service", () => ({
  TripLifecycleSchedulerService: class {},
}));
import { createHash } from "crypto";
jest.mock("@nestjs/bullmq", () => ({ InjectQueue: () => () => {} }));
import { RecurringTripsService } from "./recurring-trips.service";
import { RecurringTripTemplate } from "../../entities/recurring-trip-template.entity";
import { RecurringTripBatch } from "../../entities/recurring-trip-batch.entity";
import { RecurringTripOccurrence } from "../../entities/recurring-trip-occurrence.entity";

describe("atomic recurring confirmation", () => {
  const now = Date.parse("2026-11-04T02:00:00Z");
  beforeEach(() => jest.spyOn(Date, "now").mockReturnValue(now));
  afterEach(() => jest.restoreAllMocks());
  function setup(existing?: any, walletBalance?: string) {
    const template: any = {
      id: "template",
      ownerId: "d",
      version: 1,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      localTime: "08:00",
      prepared: {
        ownerId: "d",
        totalEstimatedFare: 100000,
        input: {
          vehicleId: "v",
          departureTime: new Date("2026-11-05T01:00:00Z"),
        },
        route: {},
        departureDate: new Date("2026-11-05T01:00:00Z"),
        arrivalDate: new Date("2026-11-05T02:00:00Z"),
        schedule: {
          estimatedArrivalTime: new Date("2026-11-05T02:00:00Z"),
          stops: [],
        },
      },
    };
    const manager: any = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('SUM(decision.delta)')) return [{ delta: 0 }];
        if (sql === 'SELECT clock_timestamp() AS now') return [{ now: new Date(Date.now()) }];
        if (sql.includes('SELECT wallet_effective_at')) return [{ active: walletBalance !== undefined }];
        if (sql.includes('SELECT available_vnd')) return [{ available_vnd: walletBalance }];
        if (sql.includes('FROM driver_wallet_fee_receivables')) return [{ has_debt: false }];
        return [];
      }),
      findOne: jest.fn(async (entity) =>
        entity === RecurringTripTemplate
          ? template
          : entity === RecurringTripBatch
            ? existing
            : null,
      ),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((_, data) => data),
      save: jest.fn(async (entity, data) => ({ id: "batch", ...(data??entity) })),
    };
    const publication: any = {
      getPolicy: jest.fn().mockResolvedValue({
        minDepartureLeadMinutes: 15,
        scheduleConflictBufferMinutes: 30,
        recurringDriverCheckLocalTime: '18:00',
        platformFeePercent: 10,
        walletMinPublicationBalanceVnd: 10000,
      }),
      assertReady: jest.fn().mockResolvedValue({}),
      write: jest.fn().mockImplementation(async () => ({
        id: `trip-${publication.write.mock.calls.length}`,
      })),
    };
    const lifecycle = {
      scheduleTripLifecycleJobs: jest.fn().mockResolvedValue(undefined),
    };
    const db: any = { transaction: jest.fn(async (fn) => fn(manager)) };
    const service = new RecurringTripsService(
      db,
      publication,
      { lockResources: jest.fn(), assertNoConflict: jest.fn() } as any,
      lifecycle as any,
      {persist:async()=>[],enqueueCreated:async()=>{}} as never,
      {initialize:async()=>{}} as never,
    );
    const input = {
      templateId: "template",
      expectedVersion: 1,
      clientRequestId: "key",
      dates: ["2026-11-05", "2026-11-06"],
    };
    return { service, manager, publication, lifecycle, input, template };
  }
  it("returns saved times in route order only for owned templates", async () => {
    const { service, template } = setup();
    const names = ["A","B","C","D","E","F","G"].map(stopName => ({stopName}));
    Object.assign(template.prepared.input, {origin:names[0],waypoints:names.slice(1,6),destination:names[6]});
    const stops = ["30:00","38:00","49:00","54:00","59:00","08:00","15:34"].map((time,sequenceOrder)=>({
      sequenceOrder, plannedArrivalTime:"2026-12-25T0"+(sequenceOrder < 5 ? 0 : 1)+":"+time+"Z"
    }));
    template.prepared.schedule = { stops: [...stops].reverse(), totalDurationMinutes:46 };
    const find = jest.fn().mockResolvedValue([template, {...template,prepared:{...template.prepared,schedule:null}}, {...template,prepared:{...template.prepared,schedule:{stops:stops.map(()=>stops[0])}}}]);
    const query = jest.fn().mockResolvedValue([]);
    Object.assign(service["db"], {getRepository:()=>({find}),query});
    const [saved, missing, invalid] = await service.list("d");
    expect(find).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({ownerId:"d"})}));
    expect(query).toHaveBeenCalledTimes(1);
    expect(saved.schedulePoints?.map(p=>p.stopName)).toEqual(names.map(p=>p.stopName));
    expect(saved.schedulePoints?.[6].plannedArrivalTime).toEqual(new Date(stops[6].plannedArrivalTime));
    expect(missing.schedulePoints).toBeUndefined();
    expect(invalid.schedulePoints).toBeUndefined();
  });
  it('blocks the whole batch below its estimated fee and accepts the same request after top-up', async () => {
    const { service, manager, publication, input } = setup(undefined, '19999');
    const blocked = await service.publishRecurringBatch('d', input);
    expect(blocked.state).toBe('BLOCKED');
    expect(blocked.outcomes.filter((row) => row.reasonCode === 'DRIVER_FEE_BALANCE_EXHAUSTED')).toHaveLength(2);
    expect(publication.write).not.toHaveBeenCalled();
    manager.query.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT available_vnd')) return [{ available_vnd: '20000' }];
      if (sql.includes('SELECT wallet_effective_at')) return [{ active: true }];
      if (sql.includes('FROM driver_wallet_fee_receivables')) return [{ has_debt: false }];
      if (sql.includes('SUM(decision.delta)')) return [{ delta: 0 }];
      if (sql === 'SELECT clock_timestamp() AS now') return [{ now: new Date(Date.now()) }];
      return [];
    });
    expect((await service.publishRecurringBatch('d', input)).state).toBe('PUBLISHED');
    expect(publication.write).toHaveBeenCalledTimes(2);
  });
  it("previews today once and blocks stale selected dates instead of substituting next week", async () => {
    const { service, template, input, publication } = setup();
    template.prepared.input.origin = { stopName: "A" };
    template.prepared.input.destination = { stopName: "B" };
    template.localTime = "10:00";
    template.weekdays = [3];
    const preview = await service.previewRecurringBatch("d", "template");
    expect(preview.dates.map((row) => row.localDate)).toEqual(["2026-11-04"]);
    input.dates = ["2026-11-04"];
    jest.spyOn(Date, "now").mockReturnValue(now + 50 * 60000);
    const result = await service.publishRecurringBatch("d", input);
    expect(result.state).toBe("BLOCKED");
    expect(publication.write).not.toHaveBeenCalled();
    expect(
      result.outcomes.some(
        (row) => row.localDate === "2026-11-04" && row.state === "BLOCKED",
      ),
    ).toBe(true);
  });
  it("does not start writing trips when any selected date has become invalid", async () => {
    const { service, publication, input } = setup();
    input.dates = ["2026-11-05", "2026-11-20"];
    const result = await service.publishRecurringBatch("d", input);
    expect(result.state).toBe("BLOCKED");
    expect(publication.write).not.toHaveBeenCalled();
    expect(
      result.outcomes.some(
        (o) => o.localDate === "2026-11-20" && o.state === "BLOCKED",
      ),
    ).toBe(true);
  });
  it("previews overlaps within the batch and permits explicitly selecting only a fitting date", async () => {
    const { service, template, input, publication } = setup();
    template.prepared.input.origin = { stopName: "A" };
    template.prepared.input.destination = { stopName: "B" };
    template.weekdays = [4, 5, 6];
    template.prepared.arrivalDate = new Date("2026-11-06T01:00:00Z");
    template.prepared.schedule.estimatedArrivalTime =
      template.prepared.arrivalDate;
    const preview = await service.previewRecurringBatch("d", "template");
    expect(preview.dates.map((row) => [row.localDate, row.state])).toEqual([
      ["2026-11-05", "ELIGIBLE"],
      ["2026-11-06", "BLOCKED"],
      ["2026-11-07", "ELIGIBLE"],
    ]);
    expect(preview.dates[1].reason).toContain("30 phút");
    input.dates = ["2026-11-06"];
    expect((await service.publishRecurringBatch("d", input)).state).toBe(
      "PUBLISHED",
    );
    expect(publication.write).toHaveBeenCalledTimes(1);
  });
  it("persists every selected occurrence and schedules only after successful transaction", async () => {
    const { service, manager, publication, lifecycle, input } = setup();
    const result = await service.publishRecurringBatch("d", input);
    expect(result.tripIds).toHaveLength(2);
    expect(publication.getPolicy).toHaveBeenCalledTimes(1);
    expect(publication.assertReady).toHaveBeenCalledTimes(2);
    expect(
      manager.save.mock.calls.filter((c) => c[0] === RecurringTripOccurrence),
    ).toHaveLength(2);
    expect(lifecycle.scheduleTripLifecycleJobs).toHaveBeenCalledTimes(2);
  });
  it("blocks all selected dates at zero driver points before creating trips", async () => {
    const { service, manager, publication, lifecycle, input } = setup();
    const original = manager.query.getMockImplementation();
    manager.query.mockImplementation((sql: string) => sql.includes('SUM(decision.delta)') ? [{ delta: -12 }] : original(sql));
    const result = await service.publishRecurringBatch('d', input);
    expect(result.state).toBe('BLOCKED');
    for (const localDate of input.dates) {
      expect(result.outcomes.find((row) => row.localDate === localDate)).toMatchObject({ state: 'BLOCKED', reason: expect.stringContaining('hết điểm tuân thủ tài xế') });
    }
    expect(publication.write).not.toHaveBeenCalled();
    expect(lifecycle.scheduleTripLifecycleJobs).not.toHaveBeenCalled();
  });
  it("checks ownership before returning a cached result", async () => {
    const { service, template, input, publication } = setup({
      state: "PUBLISHED",
      tripIds: ["old"],
    });
    template.ownerId = "other";
    await expect(service.publishRecurringBatch("d", input)).rejects.toThrow();
    expect(publication.write).not.toHaveBeenCalled();
  });
  it("replays the committed batch after a timeout even when template version changed", async () => {
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(["template", 1, ["2026-11-05", "2026-11-06"]]))
      .digest("hex");
    const ctx = setup({
      id: "saved",
      fingerprint,
      state: "PUBLISHED",
      tripIds: ["one", "two"],
      outcomes: [],
    });
    ctx.template.version = 2;
    expect(
      (await ctx.service.publishRecurringBatch("d", ctx.input)).tripIds,
    ).toEqual(["one", "two"]);
    expect(ctx.publication.write).not.toHaveBeenCalled();
    expect(ctx.lifecycle.scheduleTripLifecycleJobs).not.toHaveBeenCalled();
  });
  it("rejects conflicting operation key reuse without writing trips", async () => {
    const ctx = setup({
      id: "saved",
      fingerprint: "other",
      state: "PUBLISHED",
      tripIds: ["one"],
      outcomes: [],
    });
    await expect(
      ctx.service.publishRecurringBatch("d", ctx.input),
    ).rejects.toThrow();
    expect(ctx.publication.write).not.toHaveBeenCalled();
  });
});
