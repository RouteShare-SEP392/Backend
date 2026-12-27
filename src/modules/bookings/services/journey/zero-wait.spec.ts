import { finalZeroWait, passZeroWait } from "./zero-wait";
const stop = { type: "REST", id: "s", waitSeconds: 0, routeMeters: 123 };
const drop = { type: "DROPOFF", routeMeters: 123, id: "d" };
const pick = { type: "PICKUP", routeMeters: 123, id: "p" };
it("only closes the same occurrence after the last passenger", () => {
  expect(finalZeroWait([drop, pick, stop], drop)).toBeUndefined();
  expect(finalZeroWait([pick, stop], pick)).toBe(stop);
  for (const change of [
    { routeMeters: 124 },
    { waitSeconds: 60 },
    { pendingPickup: true },
  ]) {
    expect(finalZeroWait([pick, { ...stop, ...change }], pick)).toBeUndefined();
  }
});
it("records both events once, preserving earlier arrivals", async () => {
  const query = jest.fn();
  await passZeroWait({ query } as never, "trip", "driver", stop, new Date());
  expect(query.mock.calls.map((c) => c[1][2])).toEqual([
    "REST_ARRIVE",
    "REST_DEPART",
  ]);
  query.mockClear();
  await passZeroWait(
    { query } as never,
    "trip",
    "driver",
    { ...stop, restArrivedAt: new Date() },
    new Date(),
  );
  expect(query.mock.calls.map((c) => c[1][2])).toEqual(["REST_DEPART"]);
});
