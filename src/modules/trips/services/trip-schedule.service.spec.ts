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

  it("checks both resources, active states and inclusive 30 minute buffer; excludes edited trip", async () => {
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
      "trip.departureTime <= :windowEnd",
      { windowEnd: new Date("2026-11-05T04:30:00Z") },
    );
    expect(qb.andWhere).toHaveBeenCalledWith(
      "trip.estimatedArrivalTime >= :windowStart",
      { windowStart: new Date("2026-11-05T02:30:00Z") },
    );
  });
});
