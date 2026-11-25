import { BookingReceiptService } from "./booking-receipt.service";

function fixture(patch: Record<string, unknown> = {}) {
  const row = {
    id: "b",
    passenger_id: "p",
    trip_id: "t",
    fare_status: "FINALIZED",
    status: "COMPLETED",
    total_amount: "120000.00",
    receipt_confirmed_at: null as Date | null,
    no_payment_reason: null,
    alighted: true,
    pickup_label: "A",
    dropoff_label: "B",
    planned_pickup_time: new Date("2026-10-28T02:00:00Z"),
    seats_booked: 1,
    transition_version: 2,
    ...patch,
  };
  const notices: unknown[] = [];
  const manager = {
    query: async (sql: string) => {
      if (sql.includes("FROM trips"))
        return [{ id: "t", driver_id: "d", status: "COMPLETED" }];
      if (sql.includes("UPDATE bookings SET receipt")) {
        row.receipt_confirmed_at = new Date();
        row.transition_version++;
        return [row];
      }
      if (sql.includes("UPDATE bookings SET unpaid")) return [row];
      return [row];
    },
  };
  const db = { transaction: async (fn) => fn(manager) };
  const service = new BookingReceiptService(
    db as never,
    {
      persist: async (_m, n) => {
        notices.push(n);
        return [];
      },
      enqueueCreated: async () => {},
    } as never,
  );
  return { service, row, notices };
}
describe("driver receipt acknowledgment", () => {
  it("uses the unchanged legacy fare in both receipt notices", async () => {
    const f = fixture({ total_amount: "15749.99" });
    const receipt = await f.service.confirm("d", "b");
    expect(receipt.totalAmount).toBe("15749.99");
    expect(f.notices).toEqual([
      expect.objectContaining({
        messages: [
          expect.objectContaining({
            recipientId: "d",
            body: expect.stringContaining("15.749,99 đ"),
          }),
          expect.objectContaining({
            recipientId: "p",
            body: expect.stringContaining("15.749,99 đ"),
          }),
        ],
      }),
    ]);
  });
  it("records receipt for an already completed trip without changing the fare and is idempotent", async () => {
    const f = fixture();
    const first = await f.service.confirm("d", "b");
    const second = await f.service.confirm("d", "b");
    expect(first.collectionState).toBe("RECEIVED");
    expect(second.receiptConfirmedAt).toEqual(first.receiptConfirmedAt);
    expect(f.row.total_amount).toBe("120000.00");
    expect(f.notices).toHaveLength(1);
  });
  it.each(["p", "stranger"])("denies a non-driver actor %s", async (actor) => {
    const f = fixture();
    await expect(f.service.confirm(actor, "b")).rejects.toThrow();
    expect(f.row.receipt_confirmed_at).toBeNull();
  });
  it.each([
    { total_amount: "0.00", no_payment_reason: "COVERED" },
    { fare_status: "ESTIMATED" },
    { alighted: false },
  ])(
    "rejects receipt without a positive finalized delivered fare: %j",
    async (patch) => {
      await expect(fixture(patch).service.confirm("d", "b")).rejects.toThrow();
    },
  );
});
