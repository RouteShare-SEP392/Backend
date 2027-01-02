import { BadRequestException } from "@nestjs/common";
import { TripScheduleService } from "./trip-schedule.service";

describe("TripScheduleService", () => {
  it("locks driver and vehicles deterministically and removes duplicate resources", async () => {
    const manager = { query: jest.fn().mockResolvedValue([]) };
    await new TripScheduleService().lockResources(manager as never, "d", [
      "z",
      "a",
      "z",
    ]);
    expect(manager.query.mock.calls.map((call) => call[1][0])).toEqual([
      "trip-schedule:driver:d",
      "trip-schedule:vehicle:a",
      "trip-schedule:vehicle:z",
    ]);
    expect(
      manager.query.mock.calls.every((call) =>
        call[0].includes("pg_advisory_xact_lock"),
      ),
    ).toBe(true);
  });

  it("explains the busy interval in Vietnam time without disclosing another driver's trip", async () => {
    const qb: any = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest
        .fn()
        .mockResolvedValue({
          id: "private-trip",
          driverId: "other-driver",
          departureTime: new Date("2026-11-05T01:00:00Z"),
          estimatedArrivalTime: new Date("2026-11-05T03:00:00Z"),
        }),
    };
    const manager = { getRepository: () => ({ createQueryBuilder: () => qb }) };
    try {
      await new TripScheduleService().assertNoConflict(manager as never, {
        bufferMinutes: 17,
        driverId: "d",
        vehicleId: "v",
        departureTime: new Date("2026-11-05T02:00:00Z"),
        estimatedArrivalTime: new Date("2026-11-05T04:00:00Z"),
      });
      throw new Error("Expected a schedule conflict");
    } catch (error) {
      expect(error.message).toContain("17 phút");
      expect(error.message).toContain("08:00");
      expect(error.message).toContain("10:00");
      expect(error.message).toContain("05/11/2026");
      expect(error.message).not.toContain("private-trip");
      expect(error.message).not.toContain("other-driver");
    }
  });

  it("checks both resources, active states and exclusive 30 minute buffer; excludes edited trip", async () => {
    const qb: any = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({ id: "busy" }),
    };
    const manager = { getRepository: () => ({ createQueryBuilder: () => qb }) };
    await expect(
      new TripScheduleService().assertNoConflict(
        manager as never,
        {
          bufferMinutes: 30,
          driverId: "d",
          vehicleId: "v",
          departureTime: new Date("2026-11-05T03:00:00Z"),
          estimatedArrivalTime: new Date("2026-11-05T04:00:00Z"),
        },
        "old",
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(qb.andWhere).toHaveBeenCalledWith("trip.id != :excludeTripId", {
      excludeTripId: "old",
    });
    expect(qb.andWhere).toHaveBeenCalledWith(
      "trip.departureTime < :windowEnd",
      { windowEnd: new Date("2026-11-05T04:30:00Z") },
    );
    expect(qb.andWhere).toHaveBeenCalledWith(
      "trip.estimatedArrivalTime > :windowStart",
      { windowStart: new Date("2026-11-05T02:30:00Z") },
    );
  });
});
