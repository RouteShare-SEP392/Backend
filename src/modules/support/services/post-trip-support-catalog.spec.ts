import { SUPPORT_TOPICS } from "./post-trip-support-catalog";

describe("post-trip support catalog seed", () => {
  it("keeps first-class payment issues and assigns stable unique issue keys", () => {
    expect(
      SUPPORT_TOPICS.find((topic) => topic.key === "payment")?.issues,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "cash_difference",
          answerRequired: true,
        }),
      ]),
    );
    const keys = SUPPORT_TOPICS.flatMap((topic) =>
      topic.issues.map((issue) => issue.key),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("allows safety reports without mandatory input", () => {
    const safety = SUPPORT_TOPICS.find((topic) => topic.key === "safety");
    expect(safety?.issues.length).toBeGreaterThan(0);
    expect(safety?.issues.every((issue) => !issue.answerRequired)).toBe(true);
  });
});
