import { ReviewsService } from "./reviews.service";

function setup(overrides = {}, tripStatus = "COMPLETED", previous?: object, version: number | null = 2) {
  const booking = {
    id: "b",
    trip_id: "t",
    passenger_id: "p",
    status: "COMPLETED",
    boarded: true,
    alighted: true,
    ...overrides,
  };
  const query = jest.fn(async (sql: string) => {
    if (sql.includes("FROM trips"))
      return [{ id: "t", driver_id: "d", status: tripStatus, journey_fare_policy_version: version }];
    if (sql.includes("FROM bookings")) return [booking];
    if (sql.includes("SELECT * FROM reviews"))
      return previous ? [previous] : [];
    return [];
  });
  const db = {
    query: jest.fn(async () => [{ trip_id: "t" }]),
    transaction: async (fn: (m: unknown) => unknown) => fn({ query }),
  };
  return { service: new ReviewsService(db as never), query };
}

it.each(["PENDING", "CONFIRMED", "CANCELLED", "REJECTED", "EXPIRED"])(
  "rejects %s even if stale operation events exist",
  async (status) => {
    const { service, query } = setup({ status });
    await expect(
      service.submitPassenger("p", { bookingId: "b", rating: 5 }),
    ).rejects.toThrow();
    expect(
      query.mock.calls.some(([sql]) => sql.includes("INSERT INTO reviews")),
    ).toBe(false);
  },
);

it('allows legacy passenger review after ALIGHT without rewriting booking state or waiting for trip completion', async () => {
  const { service, query } = setup({ status: 'CONFIRMED' }, 'IN_PROGRESS', undefined, null);
  await expect(service.submitPassenger('p', { bookingId: 'b', rating: 5 })).resolves.toBe(true);
  await expect(service.submitDriver('d', 't', [{ bookingId: 'b', rating: 5 }])).rejects.toThrow();
  expect(query.mock.calls.some(([sql]) => sql.includes('UPDATE bookings'))).toBe(false);
});

it.each([{ boarded: false }, { alighted: false }, { trip_id: "other" }])(
  "rejects missing events or cross-trip booking %j",
  async (override) => {
    const { service, query } = setup(override);
    await expect(
      service.submitDriver("d", "t", [{ bookingId: "b", rating: 5 }]),
    ).rejects.toThrow();
    expect(
      query.mock.calls.some(([sql]) => sql.includes("INSERT INTO reviews")),
    ).toBe(false);
  },
);

it("allows passenger after ALIGHT while the driver is still driving, but denies driver reviews", async () => {
  const { service } = setup({}, "IN_PROGRESS");
  await expect(
    service.submitPassenger("p", { bookingId: "b", rating: 5 }),
  ).resolves.toBe(true);
  await expect(
    service.submitDriver("d", "t", [{ bookingId: "b", rating: 5 }]),
  ).rejects.toThrow();
});

it("denies cross-account passenger and driver writes", async () => {
  const { service, query } = setup();
  await expect(
    service.submitPassenger("stranger", { bookingId: "b", rating: 5 }),
  ).rejects.toThrow();
  await expect(
    service.submitDriver("stranger", "t", [{ bookingId: "b", rating: 5 }]),
  ).rejects.toThrow();
  expect(
    query.mock.calls.some(([sql]) => sql.includes("INSERT INTO reviews")),
  ).toBe(false);
});

it("replays identical normalized input without a second insert and rejects conflicting replay", async () => {
  const { service, query } = setup({}, "COMPLETED", {
    reviewee_id: "d",
    role: "AS_DRIVER",
    rating: 5,
    comment: null,
    feedback_codes: [],
  });
  await expect(
    service.submitPassenger("p", { bookingId: "b", rating: 5, comment: "  " }),
  ).resolves.toBe(true);
  await expect(
    service.submitPassenger("p", { bookingId: "b", rating: 4 }),
  ).rejects.toThrow("Bạn đã gửi đánh giá khác");
  expect(
    query.mock.calls.some(([sql]) => sql.includes("INSERT INTO reviews")),
  ).toBe(false);
});

it("validates every booking before writing any part of a batch", async () => {
  const { service, query } = setup();
  const original = query.getMockImplementation()!;
  query.mockImplementation(async (sql) =>
    sql.includes("FROM bookings")
      ? [
          {
            id: "b",
            trip_id: "t",
            passenger_id: "p",
            status: "COMPLETED",
            boarded: true,
            alighted: true,
          },
          {
            id: "bad",
            trip_id: "t",
            passenger_id: "q",
            status: "CANCELLED",
            boarded: false,
            alighted: false,
          },
        ]
      : original(sql),
  );
  await expect(
    service.submitDriver("d", "t", [
      { bookingId: "b", rating: 5 },
      { bookingId: "bad", rating: 5 },
    ]),
  ).rejects.toThrow();
  expect(
    query.mock.calls.some(([sql]) => sql.includes("INSERT INTO reviews")),
  ).toBe(false);
});

it("rejects another account invitation without acknowledging it", async () => {
  const query = jest.fn(async () => []);
  await expect(
    new ReviewsService({ query } as never).acknowledge(
      "stranger",
      "invitation",
    ),
  ).rejects.toThrow();
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining("recipient_id=$2"),
    ["invitation", "stranger"],
  );
});
