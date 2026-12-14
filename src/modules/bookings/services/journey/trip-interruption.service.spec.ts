import { TripInterruptionService } from "./trip-interruption.service";
function fixture(actor = "d") {
  const trip = {
    id: "t",
    driver_id: actor,
    status: "IN_PROGRESS",
    journey_fare_policy_version: 2,
  };
  const rows = [
    {
      id: "aboard",
      status: "CONFIRMED",
      boarded: true,
      alighted: false,
      total_amount: "70000.00",
      passenger_id: "p1",
      planned_pickup_time: new Date("2026-10-28T02:00:00Z"),
      pickup_label: "A",
      dropoff_label: "D",
      seats_booked: 1,
    },
    {
      id: "left",
      status: "COMPLETED",
      boarded: true,
      alighted: true,
      total_amount: "120000.00",
      passenger_id: "p2",
    },
  ];
  const manager = {
    query: async (sql: string, args?: unknown[]) => {
      if (sql.includes("FROM trips")) return [trip];
      if (sql.includes("SELECT b.*")) return rows;
      if (sql.includes("UPDATE bookings")) {
        const b = rows.find((b) => b.id === args![0])!;
        b.status = "CANCELLED";
        b.total_amount = "0.00";
        return [{ ...b, transition_version: 3 }];
      }
      if (sql.startsWith("UPDATE trips")) {
        trip.status = "CANCELLED";
        return [];
      }
      if (sql.includes("clock_timestamp() AS now"))
        return [{ now: new Date() }];
      return [];
    },
  };
  const service = new TripInterruptionService(
    { transaction: async (fn) => fn(manager) } as never,
    { persist: async () => [], enqueueCreated: async () => {} } as never,
    { invalidate: async () => {} } as never,
    { getJsonStrict: async () => null } as never,
  );
  return { service, trip, rows };
}
it("waives onboard fares and preserves previously alighted uncollected obligations", async () => {
  const f = fixture();
  await f.service.breakdown("d", "t");
  expect(f.trip.status).toBe("CANCELLED");
  expect(f.rows[0].total_amount).toBe("0.00");
  expect(f.rows[1].total_amount).toBe("120000.00");
});
it("denies another driver before modifying trip or bookings", async () => {
  const f = fixture();
  await expect(f.service.breakdown("other", "t")).rejects.toThrow();
  expect(f.trip.status).toBe("IN_PROGRESS");
});
it("enforces 200-char explanation boundary and rejects non-IN_PROGRESS trips", async () => {
  const ok = fixture();
  await expect(ok.service.breakdown("d", "t", " ".repeat(2) + "a".repeat(200))).resolves.toBe(true);

  const long = fixture();
  await expect(long.service.breakdown("d", "t", "a".repeat(201))).rejects.toThrow("Ghi chú tối đa 200 ký tự.");

  const closed = fixture();
  closed.trip.status = "PUBLISHED";
  await expect(closed.service.breakdown("d", "t")).rejects.toThrow("Chuyến không nhận thao tác này.");
});
