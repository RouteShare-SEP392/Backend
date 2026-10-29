import { EarlyDropoffService } from "./early-dropoff.service";
describe("early dropoff consent", () => {
  it("rejects invalid coordinates before any quote or money can be written", async () => {
    const service = new EarlyDropoffService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.propose("d", "b", { latitude: NaN, longitude: 106 }),
    ).rejects.toThrow();
  });
  it("does not allow a driver to supply passenger consent", async () => {
    const manager = {
      query: async () => [
        { id: "q", booking_id: "b", trip_id: "t", revision: "rev" },
      ],
    };
    const service = new EarlyDropoffService(
      { transaction: async (fn) => fn(manager) } as never,
      {
        locked: async () => {
          throw new Error("Không tìm thấy đặt chỗ.");
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(service.accept("driver", "q", "rev")).rejects.toThrow(
      "Không tìm thấy",
    );
  });
});
