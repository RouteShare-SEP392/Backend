import { NotificationDeliveryService } from "./notification-delivery.service";
import { NotificationPushDispatcher } from "./notification-push-dispatcher.service";

describe("NotificationDeliveryService", () => {
  const push = { enqueueCreated: jest.fn() };
  const service = new NotificationDeliveryService(
    push as unknown as NotificationPushDispatcher,
  );

  beforeEach(() => jest.clearAllMocks());

  it("persists the exact receipt amount without rounding the notice", async () => {
    const manager = { query: jest.fn().mockResolvedValue([{ id: "new" }]) };
    const body = "Đã thu: 15.749,99 đ.";
    await service.persist(manager as never, {
      eventId: "receipt",
      type: "booking.receipt_confirmed",
      bookingId: "booking",
      aggregateVersion: 1,
      messages: [{ recipientId: "owner", title: "Đã thu tiền", body }],
    });
    expect(manager.query.mock.calls[0][1]).toContain(body);
  });

  it.each(['recurringTemplateId','recurringEnrollmentId'])('persists %s without inventing a booking or trip', async (subject) => {
    const manager = {query: jest.fn().mockResolvedValue([{id:'new'}])};
    const created = await service.persist(manager as never, {eventId:'event',type:'recurring.updated',aggregateVersion:1,[subject]:'subject',messages:[{recipientId:'owner',title:'Lịch định kỳ',body:'Đã cập nhật lịch.'}]} as never);
    expect(created).toEqual([expect.objectContaining({[subject]:'subject',recipientId:'owner'})]);
    expect(created[0].bookingId).toBeUndefined();
    expect(created[0].tripId).toBeUndefined();
  });

  it('rejects a trip mixed with a recurring subject before persisting', async () => {
    const manager = {query: jest.fn()};
    await expect(service.persist(manager as never, {eventId:'event',type:'recurring.updated',tripId:'trip',recurringEnrollmentId:'enrollment',aggregateVersion:1,messages:[]} as never)).rejects.toThrow();
  });

  it("persists a trip inbox and outbox once", async () => {
    const manager = {
      query: jest
        .fn()
        .mockResolvedValueOnce([{ id: "new" }])
        .mockResolvedValueOnce([]),
    };
    const batch = {
      eventId: "event",
      type: "trip.expired",
      tripId: "trip",
      aggregateVersion: 1,
      messages: [
        {
          recipientId: "driver",
          title: "Hết hạn",
          body: "Chuyến đi đã hết hạn.",
        },
      ],
    };
    const first = await service.persist(manager as never, batch);
    const retry = await service.persist(manager as never, batch);
    expect(first).toHaveLength(1);
    expect(manager.query.mock.calls[0][0]).toContain(
      "INSERT INTO notification_push_outbox",
    );
    expect(manager.query.mock.calls[0][0]).toContain("WITH inserted AS");
    expect(retry).toHaveLength(0);
    expect(manager.query.mock.calls[0][1]).toEqual(
      expect.arrayContaining(["event", "driver", null, "trip"]),
    );
  });

  it("rejects notification with both booking and trip subjects", async () => {
    const manager = { query: jest.fn() };
    await expect(
      service.persist(manager as never, {
        eventId: "event",
        type: "x",
        bookingId: "b",
        tripId: "t",
        aggregateVersion: 1,
        messages: [],
      }),
    ).rejects.toThrow();
    expect(manager.query).not.toHaveBeenCalled();
  });
});
