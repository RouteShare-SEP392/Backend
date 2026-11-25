import { TripJourneyOperationService } from "./trip-journey-operation.service";

describe("Recurring trip completion reminder", () => {
  function fixture(eligible: boolean) {
    const now = new Date("2026-11-29T12:00:00Z");
    const trip = { driver_id: "driver", status: "IN_PROGRESS", journey_fare_policy_version: 2 };
    let completionWritten = false;
    let committed = false;
    const manager = {
      query: jest.fn(async (sql: string) => {
        if (sql.startsWith("SELECT * FROM trips")) return [trip];
        if (sql.includes("clock_timestamp()")) return [{ now }];
        if (sql.startsWith("UPDATE trips")) {
          completionWritten = true;
          trip.status = "COMPLETED";
        }
        if (sql.includes("recurring_trip_occurrences")) {
          expect(completionWritten).toBe(true);
          return eligible ? [{ ownerId: "driver" }] : [];
        }
        return [];
      }),
    };
    const notice = { outboxId: "reminder" };
    const persist = jest.fn(async (_manager, batch) =>
      batch.recurringManagementId ? [notice] : [],
    );
    const enqueueCreated = jest.fn(async () => {
      expect(committed).toBe(true);
    });
    const service = new TripJourneyOperationService(
      { transaction: async (fn) => { await fn(manager); committed = true; } } as never,
      { proximity: jest.fn() } as never,
      { legs: jest.fn(), milestones: jest.fn().mockResolvedValue([{ type: "DESTINATION" }]) } as never,
      {} as never,
      { persist, enqueueCreated } as never,
      {} as never,
    );
    return { service, manager, notice, persist, enqueueCreated };
  }

  it("persists a driver-only reminder with completion and does not recreate it on replay", async () => {
    const { service, manager, notice, persist, enqueueCreated } = fixture(true);
    await service.complete("driver", "trip");
    await service.complete("driver", "trip");

    expect(persist.mock.calls.filter(([, batch]) => batch.recurringManagementId)).toEqual([
      [manager, expect.objectContaining({
        type: "recurring.publication.after_completion",
        recurringManagementId: "driver",
        messages: [expect.objectContaining({ recipientId: "driver" })],
      })],
    ]);
    expect(enqueueCreated).toHaveBeenCalledWith([notice]);
  });

  it("skips the reminder when no eligible template is returned", async () => {
    const { service, persist } = fixture(false);
    await service.complete("driver", "trip");
    expect(persist.mock.calls.map(([, batch]) => batch.type)).toEqual(["trip.completed"]);
  });
});
