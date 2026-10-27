import { ReviewsService } from "./reviews.service";
it("rejects missing stars, unknown tags and duplicate batch bookings before writes", async () => {
  const db = { transaction: jest.fn() };
  const service = new ReviewsService(db as never);
  await expect(
    service.submitPassenger("p", { bookingId: "b", rating: 0 }),
  ).rejects.toThrow();
  await expect(
    service.submitPassenger("p", {
      bookingId: "b",
      rating: 5,
      feedbackCodes: ["unsafe-code"],
    }),
  ).rejects.toThrow();
  await expect(
    service.submitDriver("d", "t", [
      { bookingId: "b", rating: 5 },
      { bookingId: "b", rating: 4 },
    ]),
  ).rejects.toThrow();
  expect(db.transaction).not.toHaveBeenCalled();
});
it("denies review of an unboarded or absent booking without inserting it", async () => {
  const m = {
    query: jest.fn(async (sql: string) =>
      sql.includes("FROM trips")
        ? [{ id: "t", driver_id: "d", status: "COMPLETED" }]
        : [
            {
              id: "b",
              trip_id: "t",
              passenger_id: "p",
              status: "CANCELLED",
              boarded: false,
              alighted: false,
            },
          ],
    ),
  };
  const db = {
    query: async () => [{ trip_id: "t" }],
    transaction: async (fn: (m: unknown) => unknown) => fn(m),
  };
  await expect(
    new ReviewsService(db as never).submitPassenger("p", {
      bookingId: "b",
      rating: 5,
    }),
  ).rejects.toThrow();
  expect(
    m.query.mock.calls.some(([sql]) => sql.includes("INSERT INTO reviews")),
  ).toBe(false);
});
