import { BookingOperationService } from "./booking-operation.service";
it.each([undefined, "120000.00", "110000.00"])("finalizes a policy-versioned booking at ALIGHT and includes the amount in its notification (%s)", async (expectedCash) => {
  const c = {
    booking: {
      id: "b",
      passenger_id: "p",
      status: "CONFIRMED",
      dropoff_trip_leg_id: "leg",
      dropoff_fraction: "1",
      planned_pickup_time: new Date("2026-10-28T02:00:00Z"),
      pickup_label: "A",
      dropoff_label: "B",
      seats_booked: 1,
    },
    trip: {
      id: "t",
      driver_id: "d",
      status: "IN_PROGRESS",
      journey_fare_policy_version: 2,
    },
    events: [{ event_type: "BOARD" }],
    clock: new Date(),
  };
  const persisted: Array<{ messages: Array<{ body: string }> }> = [];
  const manager = {
    query: jest.fn(async (sql: string) => {
      if (
        sql.startsWith("INSERT INTO booking_stop_events") &&
        sql.includes("'ALIGHT'")
      ) {
        c.events.push({ event_type: "ALIGHT" });
      }
      return [{ transition_version: 2 }];
    }),
  };
  const finalizeAtAlight = jest.fn(async () => ({ totalAmount: "120000.00" }));
  const collect = jest.fn(async () => ({ notices: [] }));
  const service = new BookingOperationService(
    { transaction: async (fn) => fn(manager) } as never,
    {
      locked: async () => c,
      assertActive: () => {},
      requireNext: async () => {},
      proximity: async () => ({ longitude: 106, latitude: 10 }),
    } as never,
    { invalidate: async () => {} } as never,
    {
      persist: async (_m, notice) => {
        persisted.push(notice);
        return [];
      },
      enqueueCreated: async () => {},
    } as never,
    { finalizeAtAlight } as never, undefined, undefined, { collectCash: collect } as never,
  );
  c.events.length = 0;
  await expect(service.alight("d", "b")).rejects.toThrow(
    "Cần xác nhận đón khách trước.",
  );
  expect(manager.query).not.toHaveBeenCalled();
  c.events.push({ event_type: "BOARD" });
  if (expectedCash === "110000.00") {
    await expect(service.alight("d", "b", expectedCash)).rejects.toThrow();
    expect(collect).not.toHaveBeenCalled();
    expect(persisted).toHaveLength(0);
    return;
  }
  await service.alight("d", "b", expectedCash);
  await service.alight("d", "b", expectedCash);
  expect(collect).toHaveBeenCalledTimes(expectedCash ? 1 : 0);
  if (expectedCash) expect(collect).toHaveBeenCalledWith(manager, "d", "b");
  expect(finalizeAtAlight).toHaveBeenCalledTimes(1);
  expect(finalizeAtAlight).toHaveBeenCalledWith(
    manager,
    "b",
    c.clock,
    { tripLegId: "leg", fraction: "1" },
    "NORMAL",
  );
  expect(persisted).toHaveLength(1);
  expect(persisted[0].messages[0].body).toContain("120.000");
});
it("denies a stranger before code verification or state writes", async () => {
  const context = {
    locked: async () => {
      throw new Error("denied");
    },
  };
  const code = { verify: jest.fn() };
  const db = { transaction: async (fn: (m: unknown) => unknown) => fn({}) };
  const service = new BookingOperationService(
    db as never,
    context as never,
    code as never,
    {} as never,
  );
  await expect(service.board("stranger", "booking", "0047")).rejects.toThrow();
  expect(code.verify).not.toHaveBeenCalled();
});
it("does not consume a valid code or push notifications if the transaction rolls back", async () => {
  const c = {
    booking: {
      id: "b",
      status: "CONFIRMED",
      passenger_id: "p",
      arrived_at: new Date(),
    },
    trip: { id: "t", driver_id: "d", status: "IN_PROGRESS" },
    events: [],
    clock: new Date(),
    point: {
      latitude: 10,
      longitude: 106,
      accuracyMeters: 10,
      sampledAt: new Date().toISOString(),
    },
  };
  const codes = {
    verify: jest.fn(async () => "g:0047"),
    invalidate: jest.fn(),
  };
  const context = {
    assertActive: () => {},
    locked: async () => c,
    requireNext: async () => {},
    proximity: async () => c.point,
  };
  const manager = {
    query: jest.fn(async () => {
      throw new Error("write failed");
    }),
  };
  const db = {
    transaction: async (fn: (m: unknown) => unknown) => fn(manager),
  };
  const delivery = { persist: jest.fn(), enqueueCreated: jest.fn() };
  const service = new BookingOperationService(
    db as never,
    context as never,
    codes as never,
    delivery as never,
  );
  await expect(service.board("d", "b", "0047")).rejects.toThrow();
  expect(codes.verify).toHaveBeenCalledWith("b", "0047");
  expect(codes.invalidate).not.toHaveBeenCalled();
  expect(delivery.enqueueCreated).not.toHaveBeenCalled();
});
