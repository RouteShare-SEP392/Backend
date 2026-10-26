import { BookingOperationService } from "./booking-operation.service";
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
