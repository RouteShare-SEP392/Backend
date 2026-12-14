import { EarlyDropoffService } from "./early-dropoff.service";
import { createHash } from "crypto";

function completionFixture(walletSettlement?: unknown) {
  const clock = new Date("2026-12-06T02:00:00Z");
  const calculation = { input: {}, allocation: { totalAmount: "10000" } };
  const revision = createHash("sha256")
    .update(JSON.stringify({ input: calculation.input, amount: "10000" }))
    .digest("hex");
  const quote = {
    booking_id: "b",
    trip_leg_id: "leg",
    route_fraction: "0.5",
    latitude: 10,
    longitude: 106,
    revision,
    accepted_at: clock as Date | null,
    superseded_at: null as Date | null,
    completed_at: null as Date | null,
  };
  const trip = { id: "t", driver_id: "d", status: "IN_PROGRESS", journey_fare_policy_version: 2 };
  const booking = {
    id: "b",
    status: "CONFIRMED",
    passenger_id: "p",
    pickup_label: "A",
    dropoff_label: "B",
    planned_pickup_time: clock,
    seats_booked: 1,
  };
  const context = { trip, booking, clock, events: [{ event_type: "BOARD" }] };
  const query = jest.fn(async (sql: string) => {
    if (sql.startsWith("SELECT booking_id")) return [{ booking_id: "b" }];
    if (sql.startsWith("SELECT q.*")) return [quote];
    if (sql.startsWith("UPDATE booking_early_dropoff_quotes SET completed_at"))
      quote.completed_at = clock;
    return [{ transition_version: 1 }];
  });
  const proximity = jest.fn(async () => ({
    latitude: 10,
    longitude: 106,
    routeMeters: 50,
  }));
  const milestones = jest.fn(
    async (): Promise<{ routeMeters: number }[]> => [],
  );
  const fare = { totalAmount: "10000" };
  const finalizeAtAlight = jest.fn(async () => fare);
  const persist = jest.fn(async () => []);
  const service = new EarlyDropoffService(
    { transaction: async (fn) => fn({ query }) } as never,
    {
      locked: async () => context,
      assertActive: jest.fn(),
      assertForwardPosition: jest.fn(),
      proximity,
    } as never,
    {
      calculate: async () => calculation,
      finalizeAtAlight,
      output: () => fare,
    } as never,
    { persist, enqueueCreated: jest.fn() } as never,
    { legs: async () => [], milestones } as never,
    { invalidate: jest.fn() } as never,
    walletSettlement as never,
  );
  return {
    service,
    quote,
    context,
    calculation,
    query,
    proximity,
    milestones,
    fare,
    finalizeAtAlight,
    persist,
  };
}
describe("early dropoff consent", () => {
  it("exposes the accepted wallet credit only to the owner driver", async () => {
    const previewDriverCredit = jest.fn(async () => "9000");
    const { service, quote } = completionFixture({ previewDriverCredit });
    await expect(service.current("p", "b")).resolves.not.toHaveProperty("walletDriverCreditVnd");
    expect(previewDriverCredit).not.toHaveBeenCalled();
    await expect(service.current("d", "b")).resolves.toHaveProperty("walletDriverCreditVnd", "9000");
    quote.accepted_at = null;
    await expect(service.current("d", "b")).resolves.not.toHaveProperty("walletDriverCreditVnd");
    expect(previewDriverCredit).toHaveBeenCalledTimes(1);
  });
  it("rejects invalid coordinates before any quote or money can be written", async () => {
    const service = new EarlyDropoffService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.propose("d", "b", { latitude: NaN, longitude: 106 }),
    ).rejects.toThrow();
  });
  it("does not allow a driver to supply passenger consent", async () => {
    const manager = {
      query: async () => [
        { id: "q", booking_id: "b", trip_id: "t", revision: "rev" },
      ],
    };
    const service = new EarlyDropoffService(
      { transaction: async (fn) => fn(manager) } as never,
      {
        locked: async () => {
          throw new Error("Không tìm thấy đặt chỗ.");
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(service.accept("driver", "q", "rev")).rejects.toThrow(
      "Không tìm thấy",
    );
  });

  it.each([
    [
      "no consent",
      (f: ReturnType<typeof completionFixture>) => {
        f.quote.accepted_at = null;
      },
      "Khách chưa đồng ý",
    ],
    [
      "superseded point",
      (f: ReturnType<typeof completionFixture>) => {
        f.quote.superseded_at = f.context.clock;
      },
      "Chi phí đã đổi",
    ],
    [
      "changed fare",
      (f: ReturnType<typeof completionFixture>) => {
        f.calculation.allocation.totalAmount = "10100";
      },
      "Chi phí đã đổi",
    ],
    [
      "no boarding",
      (f: ReturnType<typeof completionFixture>) => {
        f.context.events = [];
      },
      "Chưa thể xác nhận",
    ],
    [
      "already alighted at booked stop",
      (f: ReturnType<typeof completionFixture>) => {
        f.context.events.push({ event_type: "ALIGHT" });
      },
      "Chưa thể xác nhận",
    ],
    [
      "invalid GPS",
      (f: ReturnType<typeof completionFixture>) => {
        f.proximity.mockRejectedValueOnce(new Error("GPS không hợp lệ"));
      },
      "GPS không hợp lệ",
    ],
    [
      "earlier stop pending",
      (f: ReturnType<typeof completionFixture>) => {
        f.milestones.mockResolvedValueOnce([{ routeMeters: 30 }]);
      },
      "Cần xử lý điểm trước",
    ],
  ] as const)(
    "rejects %s without recording ALIGHT, fare or notification",
    async (_name, arrange, message) => {
      const fixture = completionFixture();
      arrange(fixture);
      await expect(
        fixture.service.complete("d", "q", fixture.quote.revision),
      ).rejects.toThrow(message);
      expect(
        fixture.query.mock.calls.every(([sql]) => sql.startsWith("SELECT")),
      ).toBe(true);
      expect(fixture.finalizeAtAlight).not.toHaveBeenCalled();
      expect(fixture.persist).not.toHaveBeenCalled();
    },
  );

  it("records ALIGHT, fare and notification only once when confirmation is retried", async () => {
    const { service, quote, query, fare, finalizeAtAlight, persist } =
      completionFixture();
    await expect(service.complete("d", "q", quote.revision)).resolves.toEqual(
      fare,
    );
    await expect(service.complete("d", "q", quote.revision)).resolves.toEqual(
      fare,
    );
    expect(
      query.mock.calls.filter(
        ([sql]) =>
          sql.startsWith("INSERT INTO booking_stop_events") &&
          sql.includes("'ALIGHT'"),
      ),
    ).toHaveLength(1);
    expect(finalizeAtAlight).toHaveBeenCalledTimes(1);
    expect(finalizeAtAlight).toHaveBeenCalledWith(
      expect.anything(),
      "b",
      expect.any(Date),
      { tripLegId: "leg", fraction: "0.5" },
      "EARLY",
    );
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("rejects reason over 200 chars and dropoff point outside booked segment", async () => {
    const f = completionFixture();
    await expect(
      f.service.propose("d", "b", { latitude: 10, longitude: 106 }, "x".repeat(201)),
    ).rejects.toThrow("Điểm xuống hoặc ghi chú không hợp lệ.");
    f.proximity.mockResolvedValueOnce({ latitude: 10, longitude: 106, routeMeters: 50, routeLegId: "leg", fraction: 0.5 } as never);
    Object.assign(f.calculation.input, {
      targetBookingId: "b",
      legs: [{ id: "leg", sequenceOrder: 0 }],
      bookings: [{ id: "b", pickup: { tripLegId: "leg", fraction: "0.1" }, dropoff: { tripLegId: "leg", fraction: "0.5" } }],
    });
    await expect(
      f.service.propose("d", "b", { latitude: 10, longitude: 106 }, "x".repeat(200)),
    ).rejects.toThrow("Điểm xuống phải nằm trong chặng đã đặt.");
  });
});
