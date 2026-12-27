import { TripJourneyOperationService } from "./trip-journey-operation.service";

it("keeps the rest pending until arrival and the full rest interval are confirmed", async () => {
  const arrival = new Date("2026-12-06T02:00:00Z");
  let now = arrival;
  const rest = { id: "rest", type: "REST", waitSeconds: 60, restArrivedAt: undefined as Date | undefined };
  const writes: string[] = [];
  const query = async (sql: string, params?: unknown[]) => {
    if (sql.startsWith("SELECT * FROM trips")) return [{ driver_id: "driver", status: "IN_PROGRESS" }];
    if (sql.includes("clock_timestamp()")) return [{ now }];
    if (sql.startsWith("INSERT INTO trip_operation_events")) {
      const event = String(params?.[2]);
      writes.push(event);
      if (event === "REST_ARRIVE") rest.restArrivedAt = now;
    }
    return [];
  };
  const service = new TripJourneyOperationService(
    { transaction: async (fn) => fn({ query }) } as never,
    { proximity: jest.fn() } as never,
    { legs: async () => [], milestones: async () => [rest] } as never,
    {} as never,
    {} as never,
    {} as never,
  );

  await expect(service.complete("driver", "trip")).rejects.toThrow("Cần hoàn tất các điểm đón/trả/dừng trước.");
  await expect(service.rest("driver", "trip", "rest", true)).rejects.toThrow("Chưa hết thời gian dừng");
  expect(writes).toEqual([]);
  await service.rest("driver", "trip", "rest", false);
  now = new Date(arrival.getTime() + 59000);
  await expect(service.rest("driver", "trip", "rest", true)).rejects.toThrow("Chưa hết thời gian dừng");
  now = new Date(arrival.getTime() + 60000);
  await service.rest("driver", "trip", "rest", true);
  expect(writes).toEqual(["REST_ARRIVE", "REST_DEPART"]);
});

describe("Recurring trip completion reminder", () => {
  function fixture(eligible: boolean, receiptConfirmed = true, totalAmount = 9600, exempt = false) {
    const now = new Date("2026-11-29T12:00:00Z");
    const trip = { driver_id: "driver", status: "IN_PROGRESS", journey_fare_policy_version: 2 };
    let completionWritten = false;
    let committed = false;
    const manager = {
      query: jest.fn(async (sql: string) => {
        if (sql.startsWith("SELECT * FROM trips")) return [trip];
        if (sql.includes("receipt_confirmed_at IS NULL"))
          return !receiptConfirmed && totalAmount > 0 && !exempt ? [{ id: "booking" }] : [];
        if (sql.includes("clock_timestamp()")) return [{ now }];
        if (sql.startsWith("UPDATE trips")) {
          completionWritten = true;
          trip.status = "COMPLETED";
        }
        if (sql.includes("recurring_trip_occurrences")) {
          expect(completionWritten).toBe(true);
          return eligible ? [{ ownerId: "driver" }] : [];
        }
        return [];
      }),
    };
    const notice = { outboxId: "reminder" };
    const persist = jest.fn(async (_manager, batch) =>
      batch.recurringManagementId ? [notice] : [],
    );
    const enqueueCreated = jest.fn(async () => {
      expect(committed).toBe(true);
    });
    const service = new TripJourneyOperationService(
      { transaction: async (fn) => { await fn(manager); committed = true; } } as never,
      { proximity: jest.fn() } as never,
      { legs: jest.fn(), milestones: jest.fn().mockResolvedValue([{ type: "DESTINATION" }]) } as never,
      {} as never,
      { persist, enqueueCreated } as never,
      {} as never,
    );
    return { service, manager, notice, persist, enqueueCreated, trip, confirmReceipt: () => { receiptConfirmed = true; } };
  }

  it("blocks completion before writes until an outstanding fare is received", async () => {
    const { service, manager, persist, trip, confirmReceipt } = fixture(false, false);
    await expect(service.complete("driver", "trip")).rejects.toThrow("Xác nhận đã thu");
    expect(trip.status).toBe("IN_PROGRESS");
    expect(manager.query.mock.calls.some(([sql]) => sql.startsWith("UPDATE trips"))).toBe(false);
    expect(persist).not.toHaveBeenCalled();
    confirmReceipt();
    await expect(service.complete("driver", "trip")).resolves.toBe(true);
    expect(trip.status).toBe("COMPLETED");
  });

  it.each([[0, false], [9600, true]])("allows completion when no payment is required (%s, %s)", async (amount, exempt) => {
    const { service } = fixture(false, false, amount, exempt);
    await expect(service.complete("driver", "trip")).resolves.toBe(true);
  });

  it("persists a driver-only reminder with completion and does not recreate it on replay", async () => {
    const { service, manager, notice, persist, enqueueCreated } = fixture(true);
    await service.complete("driver", "trip");
    await service.complete("driver", "trip");

    expect(persist.mock.calls.filter(([, batch]) => batch.recurringManagementId)).toEqual([
      [manager, expect.objectContaining({
        type: "recurring.publication.after_completion",
        recurringManagementId: "driver",
        messages: [expect.objectContaining({ recipientId: "driver" })],
      })],
    ]);
    expect(enqueueCreated).toHaveBeenCalledWith([notice]);
  });

  it("skips the reminder when no eligible template is returned", async () => {
    const { service, persist } = fixture(false);
    await service.complete("driver", "trip");
    expect(persist.mock.calls.map(([, batch]) => batch.type)).toEqual(["trip.completed"]);
  });
});

it("passes an empty zero-wait stop once under lock, including old client retries", async()=>{
 const writes:string[]=[];
 const rest={id:"s",type:"REST",waitSeconds:0,pendingPickup:true};
 const query=async(sql:string,params:unknown[])=>{
  if(sql.startsWith("SELECT * FROM trips"))return [{driver_id:"driver",status:"IN_PROGRESS"}];
  if(sql.includes("clock_timestamp()"))return [{now:new Date()}];
  if(sql.startsWith("INSERT INTO trip_operation_events"))writes.push(String(params[2]));
  if(sql.startsWith("SELECT 1 FROM trip_operation_events")&&writes.includes(String(params[2])))return [{}];
  return [];
 };
 const proximity=jest.fn();
 const service=new TripJourneyOperationService(
 {transaction:async(fn)=>fn({query})} as never,{proximity} as never,
 {legs:async()=>[],milestones:async()=>[rest]} as never,{} as never,{} as never,{} as never);
 const pass=(actor="driver",depart=false)=>service.rest(actor,"t","s",depart);
 await expect(pass("other")).rejects.toThrow();
 await expect(pass()).rejects.toThrow("chờ duyệt");
 rest.pendingPickup=false;
 proximity.mockRejectedValueOnce(new Error("GPS"));
 await expect(pass()).rejects.toThrow("GPS");
 expect(writes).toEqual([]);
 await pass();
 await pass();
 await pass("driver",true);
 expect(writes).toEqual(["REST_ARRIVE","REST_DEPART"]);
});
