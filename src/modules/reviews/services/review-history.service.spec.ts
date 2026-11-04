import { ReviewHistoryService } from "./review-history.service";
const ids = [
  "00000000-0000-0000-0000-000000000001",
  "00000000-0000-0000-0000-000000000002",
];
it("scopes sent reviews to the authenticated reviewer and preserves exact cursor timestamps", async () => {
  const query = jest.fn().mockResolvedValue([
    {
      id: ids[1],
      cursorAt: "2026-11-04T01:00:00.123456Z",
      role: "PASSENGER",
      comment: "Xe sạch",
      rating: 5,
    },
    { id: ids[0], cursorAt: "2026-11-04T01:00:00.123455Z" },
  ]);
  const service = new ReviewHistoryService({ query } as never);
  const page = await service.list("actor", 1, undefined, ids[0]);
  expect(page.items).toEqual([
    { id: ids[1], role: "PASSENGER", comment: "Xe sạch", rating: 5 },
  ]);
  expect(page.hasNextPage).toBe(true);
  expect(query.mock.calls[0][0]).toContain("r.reviewer_id=$1");
  expect(query.mock.calls[0][1]).toContain("actor");
  expect(query.mock.calls[0][1]).toContain(ids[0]);
  await service.list("other-actor", 1, page.endCursor!);
  expect(query.mock.calls[1][1]).toContain("other-actor");
  expect(query.mock.calls[1][1]).toContain("2026-11-04T01:00:00.123456Z");
});
it("rejects invalid page size, booking filter and cursor without querying and returns an honest empty page", async () => {
  const query = jest.fn().mockResolvedValue([]);
  const service = new ReviewHistoryService({ query } as never);
  for (const size of [0, 51, 1.5])
    await expect(service.list("a", size)).rejects.toThrow();
  await expect(service.list("a", 20, "invalid")).rejects.toThrow();
  await expect(service.list("a", 20, undefined, "invalid")).rejects.toThrow();
  expect(query).not.toHaveBeenCalled();
  expect(await service.list("a", 20)).toEqual({
    items: [],
    hasNextPage: false,
    endCursor: null,
  });
});
