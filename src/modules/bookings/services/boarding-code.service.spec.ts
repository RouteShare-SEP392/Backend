import { BoardingCodeService } from "./boarding-code.service";
it("preserves a four-digit leading-zero code and uses a separate strict Redis namespace", async () => {
  const redis = {
    evalStrict: jest.fn(
      async (_script: string, _keys: string[]) => "generation:0047",
    ),
  };
  const service = new BoardingCodeService(redis as never);
  expect(await service.issue("booking")).toBe("0047");
  expect(redis.evalStrict.mock.calls[0][1]).toEqual(["boarding:code:booking"]);
});
it("does not bypass unavailable Redis or accept malformed/blocked codes", async () => {
  const service = new BoardingCodeService({
    evalStrict: async () => -2,
  } as never);
  await expect(service.verify("b", "1234")).rejects.toThrow();
  await expect(service.verify("b", "12345")).rejects.toThrow();
  const offline = new BoardingCodeService({
    evalStrict: async () => {
      throw new Error("offline");
    },
  } as never);
  await expect(offline.issue("b")).rejects.toThrow();
});

it("accepts valid 4-digit verify, handles expiry/wrong codes, and enforces 60/min quota boundary", async () => {
  const valid = new BoardingCodeService({ evalStrict: async () => "gen:0047" } as never);
  await expect(valid.verify("b", "0047")).resolves.toBe("gen:0047");

  const expired = new BoardingCodeService({ evalStrict: async () => -3 } as never);
  await expect(expired.verify("b", "0047")).rejects.toThrow("Mã đón đã hết hiệu lực. Khách cần mở lại mã đón.");

  const wrong = new BoardingCodeService({ evalStrict: async () => -1 } as never);
  await expect(wrong.verify("b", "9999")).rejects.toThrow("Mã đón không chính xác.");

  const atLimit = new BoardingCodeService({ evalStrict: async () => 60 } as never);
  await expect(atLimit.consumeIssueQuota("driver")).resolves.toBeUndefined();

  const overLimit = new BoardingCodeService({ evalStrict: async () => 61 } as never);
  await expect(overLimit.consumeIssueQuota("driver")).rejects.toThrow("Bạn làm mới mã quá nhanh. Thử lại sau một phút.");
});
