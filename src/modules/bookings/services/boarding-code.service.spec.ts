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
