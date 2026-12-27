import { PendingCapacityService } from "./pending-capacity.service";
import { BookingWriterService } from "./booking-writer.service";
jest.mock("@nestjs/bullmq", () => ({ InjectQueue: () => () => {} }));
import { ConflictException } from "@nestjs/common";
import { BookingCommandService } from "./booking-command.service";

describe("BookingCommandService.create", () => {
  const input = {
    clientRequestId: "key",
    tripId: "trip",
    pickup: { latitude: 10, longitude: 106 },
    pickupLabel: "A",
    pickupTripLegId: "a",
    pickupFraction: "0.100000000",
    dropoff: { latitude: 11, longitude: 107 },
    dropoffLabel: "B",
    dropoffTripLegId: "b",
    dropoffFraction: "0.900000000",
    seatsBooked: 1,
    acceptedPickupTime: new Date("2030-01-01T01:20:00Z"),
  };
  function creationFixture(
    plannedAt = new Date("2030-01-01T01:20:00Z"),
    seatsOffered = 3,
    conductDelta = 0,
  ) {
    const save = jest.fn(async (value) => value);
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('SUM(decision.delta)')) return [{ delta: conductDelta }];
      if (sql.includes("clock_timestamp"))
        return [{ now: new Date("2030-01-01T00:00:00Z") }];
      if (sql.includes("cost_per_km"))
        return [{ id: "a", distance_meters: 1000, cost_per_km: "2000" }];
      if (sql.includes("ST_LineSubstring")) return [{ distance_meters: 1000 }];
      return [];
    });
    const manager = {
      query,
      getRepository: (entity: { name: string }) => ({
        findOne: async () =>
          entity.name === "Trip"
            ? {
                id: "trip",
                driverId: "driver",
                status: "PUBLISHED",
                totalSeatsOffered: seatsOffered,
                isInstantBooking: false,
              }
            : null,
        create: (value) => value,
        save,
      }),
    };
    let persisted = null;
    const db = {
      getRepository: () => ({ findOne: async ({ where }) =>
        persisted?.passengerId === where.passengerId && persisted?.clientRequestId === where.clientRequestId ? persisted : null }),
      transaction: async (fn) => {
        const result = await fn(manager);
        persisted = result.booking;
        return result;
      },
    };
    const routes = {
      resolve: jest.fn(async () => ({
        pickup: { ...input.pickup, tripLegId: "a", fraction: "0.1", plannedAt },
        dropoff: {
          ...input.dropoff,
          tripLegId: "b",
          fraction: "0.9",
          plannedAt: new Date("2030-01-01T02:00:00Z"),
        },
        spans: [{ tripLegId: "a", startFraction: "0.1", endFraction: "0.9" }],
      })),
    };
    const queue = {
      persistForBoth: jest.fn(async (_manager, work) => [work]),
      enqueueCreated: jest.fn(),
    };
    return {
      service: new BookingCommandService(
        db as never,
        new BookingWriterService(routes as never,queue as never,new PendingCapacityService(),{getAppSettings:async()=>({repeatPassengerDiscountMaxPercent:30})} as never),
        queue as never,
        queue as never,
      ),
      save,
      queue,
    };
  }
  it("returns the persisted booking when the passenger retries after losing the response", async () => {
    const { service, save, queue } = creationFixture();
    const first = await service.create("passenger", input as never);
    const writes = save.mock.calls.length;
    const replay = await service.create("passenger", input as never);
    expect(replay).toBe(first);
    expect(save.mock.calls).toHaveLength(writes);
    expect(queue.enqueueCreated).toHaveBeenCalledTimes(1);
  });

  it("rejects a segment that no longer has enough seats before writing a booking", async () => {
    const { service, save, queue } = creationFixture(undefined, 1);
    await expect(service.create("passenger", { ...input, seatsBooked: 2 } as never)).rejects.toThrow(/ghế|chỗ/i);
    expect(save).not.toHaveBeenCalled();
    expect(queue.enqueueCreated).not.toHaveBeenCalled();
  });

  it('does not create a new booking or notification at zero passenger points', async () => {
    const { service, save, queue } = creationFixture(undefined, 3, -12);
    await expect(service.create('passenger', input as never)).rejects.toMatchObject({ code: 'CONDUCT_POINTS_EXHAUSTED' });
    expect(save).not.toHaveBeenCalled();
    expect(queue.persistForBoth).not.toHaveBeenCalled();
  });
  it("persists notification intent inside the creation transaction and rolls back on failure", async () => {
    const { service, queue } = creationFixture();
    const persist = jest
      .fn()
      .mockRejectedValue(new Error("outbox unavailable"));
    (queue as any).persistForBoth = persist;
    await expect(service.create("passenger", input as never)).rejects.toThrow(
      "outbox unavailable",
    );
    expect(queue.enqueueCreated).not.toHaveBeenCalled();
  });
  it("saves the accepted vehicle pickup appointment as the pending deadline", async () => {
    const { service } = creationFixture(
      new Date(input.acceptedPickupTime.getTime() + 1),
    );
    const booking = await service.create("passenger", input as never);
    expect(booking.plannedPickupTime).toEqual(input.acceptedPickupTime);
    expect(booking.expiresAt).toEqual(input.acceptedPickupTime);
  });
  it("rejects a pickup schedule different from the accepted preview without writing or notifying", async () => {
    const { service, save, queue } = creationFixture(
      new Date("2030-01-01T01:35:00Z"),
    );
    await expect(
      service.create("passenger", input as never),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(save).not.toHaveBeenCalled();
    expect(queue.enqueueCreated).not.toHaveBeenCalled();
  });
  it("treats another accepted pickup appointment as a different idempotent request", () => {
    const { service } = creationFixture();
    expect(service.fingerprint(input as never)).not.toBe(
      service.fingerprint({
        ...input,
        acceptedPickupTime: new Date("2030-01-01T01:35:00Z"),
      } as never),
    );
  });
  it("returns the original booking for an identical retry without writing another notification", async () => {
    const original = { id: "existing", requestFingerprint: "" };
    const findOne = jest.fn(async () => original);
    const db = { getRepository: () => ({ findOne }), transaction: jest.fn() };
    const service = new BookingCommandService(
      db as never,
      {} as never,
      {} as never,
      {} as never,
    );
    original.requestFingerprint = service.fingerprint(input as never);
    await expect(service.create("passenger", input as never)).resolves.toBe(
      original,
    );
    expect(db.transaction).not.toHaveBeenCalled();
  });
  it("rejects a conflicting reuse of the same request key", async () => {
    const db = {
      getRepository: () => ({
        findOne: async () => ({ requestFingerprint: "other" }),
      }),
      transaction: jest.fn(),
    };
    const service = new BookingCommandService(
      db as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.create("passenger", input as never),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.transaction).not.toHaveBeenCalled();
  });
});

describe("BookingCommandService.confirm", () => {
  it.each(["PUBLISHED", "IN_PROGRESS"])(
    "confirms with capacity checks and progress validation when %s",
    async (tripStatus) => {
      const booking = {
        id: "winner",
        tripId: "trip",
        passengerId: "p1",
        status: "PENDING",
        seatsBooked: 1,
        transitionVersion: 1,
        expiresAt: new Date("2030-01-01"),
        plannedPickupTime: new Date("2030-01-01"),
        bookingCode: "RS1",
      };
      const trip = {
        id: "trip",
        driverId: "driver",
        status: tripStatus,
        totalSeatsOffered: 1,
      };
      const displaced = [
        {
          id: "loser",
          tripId: "trip",
          passengerId: "p2",
          status: "REJECTED",
          seatsBooked: 1,
          transitionVersion: 2,
          bookingCode: "RS2",
          rejectionReasonCode: "SEATS_UNAVAILABLE",
        },
      ];
      const segment = {
        tripLegId: "leg",
        startFraction: "0",
        endFraction: "1",
      };
      const query = jest.fn(async (sql: string) =>
        sql.includes("clock_timestamp")
          ? [{ now: new Date("2029-01-01") }]
          : sql.includes("FROM booking_segments s")
            ? []
            : sql.includes("cost_per_km")
              ? [{ id: "leg", distance_meters: 1000, cost_per_km: "1000" }]
              : sql.includes("ST_LineSubstring")
                ? [{ distance_meters: 1000 }]
                : [],
      );
      const manager = {
        query,
        getRepository: (entity: { name: string }) => ({
          findOne: async () => (entity.name === "Trip" ? trip : booking),
          find: async () => [segment],
          save: async () => booking,
        }),
      };
      let committed = false;
      const db = {
        getRepository: () => ({ findOne: async () => booking }),
        transaction: async (fn: (m: typeof manager) => Promise<unknown>) => {
          const result = await fn(manager);
          committed = true;
          return result;
        },
      };
      const queue = {
        persistForBoth: jest.fn(async (_manager, work) => [work]),
        enqueueCreated: jest.fn(async () => {
          expect(committed).toBe(true);
        }),
      };
      const pending = { rejectUnfillable: jest.fn(async () => displaced) };
      const positions = { assertCanApprove: jest.fn(async () => {}) };
      const service = new BookingCommandService(
        db as never,
        { openConfirmedChat: jest.fn() } as never,
        queue as never,
        queue as never,
        pending as never,
        positions as never,
      );
      await expect(service.confirm("p1", "winner")).rejects.toThrow("Chỉ tài xế");
      await expect(service.confirm("other", "winner")).rejects.toThrow("Không tìm thấy");
      expect(booking.status).toBe("PENDING");
      expect(queue.persistForBoth).not.toHaveBeenCalled();
      await service.confirm("driver", "winner");
      expect(positions.assertCanApprove).toHaveBeenCalledTimes(
        tripStatus === "IN_PROGRESS" ? 1 : 0,
      );
      expect(pending.rejectUnfillable).toHaveBeenCalledWith(
        manager,
        trip,
        new Date("2029-01-01"),
      );
      expect(queue.persistForBoth).toHaveBeenCalledTimes(2);
      expect(queue.persistForBoth).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          bookingId: "loser",
          rejectionReasonCode: "SEATS_UNAVAILABLE",
        }),
      );
    },
  );
  it("leaves a pending request unchanged when another confirmed booking used the last seat", async () => {
    const booking = {
      id: "booking",
      tripId: "trip",
      passengerId: "passenger",
      status: "PENDING",
      seatsBooked: 1,
      expiresAt: new Date("2030-01-01"),
      bookingCode: "RS",
    };
    const trip = {
      id: "trip",
      driverId: "driver",
      status: "PUBLISHED",
      totalSeatsOffered: 1,
    };
    const query = jest.fn(async (sql: string) =>
      sql.includes("clock_timestamp")
        ? [{ now: new Date("2029-01-01") }]
        : sql.includes("FROM booking_segments s")
          ? [
              {
                trip_leg_id: "leg",
                start_fraction: "0",
                end_fraction: "1",
                seats_booked: 1,
              },
            ]
          : [],
    );
    const manager = {
      query,
      getRepository: (entity: { name: string }) => ({
        findOne: async () => (entity.name === "Trip" ? trip : booking),
        find: async () => [
          { tripLegId: "leg", startFraction: "0", endFraction: "1" },
        ],
        save: jest.fn(),
      }),
    };
    const db = {
      getRepository: () => ({ findOne: async () => booking }),
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) =>
        fn(manager),
    };
    const queue = {
      persistForBoth: jest.fn(async (_manager, work) => [work]),
      enqueueCreated: jest.fn(),
    };
    const service = new BookingCommandService(
      db as never,
      {} as never,
      queue as never,
      queue as never,
    );
    await expect(service.confirm("driver", "booking")).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(queue.enqueueCreated).not.toHaveBeenCalled();
  });
  it("enqueues an expiry notification after committing before returning the expired error", async () => {
    const booking = {
      id: "booking",
      tripId: "trip",
      passengerId: "passenger",
      status: "PENDING",
      transitionVersion: 1,
      expiresAt: new Date("2029-01-01"),
      bookingCode: "RS",
    };
    const trip = { id: "trip", driverId: "driver" };
    const save = jest.fn(async () => booking);
    const manager = {
      query: async () => [{ now: new Date("2029-01-01") }],
      getRepository: (entity: { name: string }) => ({
        findOne: async () => (entity.name === "Trip" ? trip : booking),
        save,
      }),
    };
    let committed = false;
    const queue = {
      persistForBoth: jest.fn(async (_manager, work) => [work]),
      enqueueCreated: jest.fn(async () => {
        expect(committed).toBe(true);
      }),
    };
    const db = {
      getRepository: () => ({ findOne: async () => booking }),
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => {
        const result = await fn(manager);
        committed = true;
        return result;
      },
    };
    const service = new BookingCommandService(
      db as never,
      {} as never,
      queue as never,
      queue as never,
    );
    await expect(service.confirm("driver", "booking")).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(booking.status).toBe("EXPIRED");
    expect(booking.transitionVersion).toBe(2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(queue.enqueueCreated).toHaveBeenCalledTimes(1);
  });
});

describe("BookingCommandService.reject", () => {
  function fixture() {
    const booking = {
      id: "booking",
      tripId: "trip",
      passengerId: "passenger",
      status: "PENDING",
      transitionVersion: 1,
      plannedPickupTime: new Date("2030-01-01"),
      bookingCode: "RS",
    };
    const trip = { id: "trip", driverId: "driver" };
    const save = jest.fn(async () => booking);
    const manager = {
      query: async () => [{ now: new Date("2029-01-01") }],
      getRepository: (entity: { name: string }) => ({
        findOne: async () => (entity.name === "Trip" ? trip : booking),
        save,
      }),
    };
    const db = {
      getRepository: () => ({ findOne: async () => booking }),
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) =>
        fn(manager),
    };
    const queue = {
      persistForBoth: jest.fn(async (_manager, work) => [work]),
      enqueueCreated: jest.fn(),
    };
    return {
      booking,
      save,
      queue,
      service: new BookingCommandService(
        db as never,
        {} as never,
        queue as never,
        queue as never,
      ),
    };
  }

  it("stores the edited driver reason and includes it in the notification work", async () => {
    const { booking, queue, service } = fixture();
    await service.reject(
      "driver",
      "booking",
      "  Không thuận tiện đón tại điểm này  ",
    );
    expect(booking).toMatchObject({
      status: "REJECTED",
      rejectionReasonCode: "DRIVER_DECLINED",
      driverRejectionExplanation: "Không thuận tiện đón tại điểm này",
    });
    expect(queue.persistForBoth).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        rejectionReasonCode: "DRIVER_DECLINED",
        driverRejectionExplanation: "Không thuận tiện đón tại điểm này",
      }),
    );
  });

  it("uses the short default reason when the driver leaves it out", async () => {
    const { booking, service } = fixture();
    await service.reject("driver", "booking");
    expect(booking).toMatchObject({
      driverRejectionExplanation: "Không thể nhận yêu cầu này",
    });
  });

  it.each(["  ", "x".repeat(201)])(
    "rejects invalid explanations before changing status",
    async (explanation) => {
      const { booking, queue, service } = fixture();
      await expect(
        service.reject("driver", "booking", explanation),
      ).rejects.toThrow();
      expect(booking.status).toBe("PENDING");
      expect(queue.enqueueCreated).not.toHaveBeenCalled();
    },
  );
});

describe("active cancellation", () => {
  it.each([false, true])(
    "allows late pre-boarding cancellation and rejects it after BOARD=%s",
    async (boarded) => {
      const booking = {
        id: "b",
        tripId: "t",
        passengerId: "p",
        status: "CONFIRMED",
        transitionVersion: 1,
        plannedPickupTime: new Date("2026-10-25T10:00:00Z"),
        bookingCode: "RS",
      };
      const trip = { id: "t", driverId: "d", status: "IN_PROGRESS" };
      const save = jest.fn(async () => booking),
        enqueueCreated = jest.fn(),
        invalidate = jest.fn();
      const manager = {
        query: async (sql: string) =>
          sql.includes("clock_timestamp")
            ? [{ now: new Date("2026-10-25T10:20:00Z") }]
            : boarded
              ? [{ id: "board" }]
              : [],
        getRepository: (entity: { name: string }) => ({
          findOne: async () => (entity.name === "Trip" ? trip : booking),
          save,
        }),
      };
      const db = {
        getRepository: () => ({ findOne: async () => booking }),
        transaction: async (fn: (m: unknown) => unknown) => fn(manager),
      };
      const service = new BookingCommandService(
        db as never,
        {} as never,
        {
          enqueueCreated,
          persistForBoth: jest.fn(async (_m, w) => [w]),
        } as never,
        {
          enqueueCreated,
          persistForBoth: jest.fn(async (_m, w) => [w]),
        } as never,
        undefined,
        undefined,
        { invalidate } as never,
      );
      if (boarded) {
        await expect(
          service.cancel("p", "b", "Changed plans"),
        ).rejects.toThrow();
        expect(save).not.toHaveBeenCalled();
        expect(enqueueCreated).not.toHaveBeenCalled();
      } else {
        await expect(
          service.cancel("p", "b", "Changed plans"),
        ).resolves.toMatchObject({
          status: "CANCELLED",
          cancellationReasonCode: "PICKUP_DELAYED",
          cancellationExplanation: "Changed plans",
        });
        expect(invalidate).toHaveBeenCalledWith("b");
        expect(enqueueCreated).toHaveBeenCalledTimes(1);
      }
    },
  );
});
