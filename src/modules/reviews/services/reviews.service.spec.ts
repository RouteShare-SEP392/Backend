import { ReviewsService } from "./reviews.service";
it.each([undefined, '11111111-1111-4111-8111-111111111111'])(
  'scopes invitations in SQL before the inbox limit (booking %s)',
  async (bookingId) => {
    const db = { query: jest.fn().mockResolvedValue([]) };
    await new ReviewsService(db as never).invitations('actor', bookingId);
    const [sql, args] = db.query.mock.calls[0];
    expect(args).toEqual(['actor', bookingId ?? null]);
    expect(sql).toContain('b.id=$2::uuid');
    expect(sql.indexOf('b.id=$2::uuid')).toBeLessThan(sql.indexOf('LIMIT 20'));
    expect(sql).toContain('i.recipient_id=$1');
  },
);
it.each([1, 2])(
  "requires a non-blank reason at %s stars for both roles before any database access",
  async (rating) => {
    const db = { query: jest.fn(), transaction: jest.fn() };
    const service = new ReviewsService(db as never);
    for (const comment of [undefined, "", "  \n\t "]) {
      await expect(
        service.submitPassenger("p", { bookingId: "b", rating, comment }),
      ).rejects.toThrow("Vui lòng nhập lý do khi đánh giá từ 2 sao trở xuống.");
      await expect(
        service.submitDriver("d", "t", [
          { bookingId: "a", rating: 5 },
          { bookingId: "b", rating, comment },
        ]),
      ).rejects.toThrow("Vui lòng nhập lý do khi đánh giá từ 2 sao trở xuống.");
    }
    expect(db.query).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled();
  },
);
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
it("persists trimmed reasons for both roles and keeps higher-rating comments optional", async () => {
  const query = jest.fn(async (sql: string) => {
    if (sql.includes("FROM trips"))
      return [{ id: "t", driver_id: "d", status: "COMPLETED" }];
    if (sql.includes("FROM bookings"))
      return [
        {
          id: "b",
          trip_id: "t",
          passenger_id: "p",
          status: "COMPLETED",
          boarded: true,
          alighted: true,
        },
      ];
    return [];
  });
  const db = {
    query: jest.fn(async () => [{ trip_id: "t" }]),
    transaction: async (fn: (m: unknown) => unknown) => fn({ query }),
  };
  const service = new ReviewsService(db as never);
  await expect(
    service.submitPassenger("p", {
      bookingId: "b",
      rating: 1,
      comment: "  Đến trễ  ",
    }),
  ).resolves.toBe(true);
  await expect(
    service.submitDriver("d", "t", [
      { bookingId: "b", rating: 2, comment: "  Không đúng giờ  " },
    ]),
  ).resolves.toBe(true);
  await expect(
    service.submitPassenger("p", {
      bookingId: "b",
      rating: 3,
      comment: null as never,
    }),
  ).resolves.toBe(true);
  const writes = query.mock.calls.filter(([sql]) =>
    sql.includes("INSERT INTO reviews"),
  ) as unknown as [string, unknown[]][];
  expect(writes.map(([, params]) => params[7])).toEqual([
    "Đến trễ",
    "Không đúng giờ",
    null,
  ]);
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
