import { ActivePassengerContactService } from "./active-passenger-contact.service";
it("authorizes contact projection and reuses signed avatars across polls", async () => {
  const query = jest
    .fn()
    .mockResolvedValue([
      {
        bookingId: "b",
        userId: "u",
        phone: "0901234567",
        avatar: "uploads/u/avatar/a.jpg",
      },
    ]);
  const storage = {
    isGoogleAvatar: jest.fn(() => false),
    getReadSasUrl: jest.fn(async () => "signed-avatar"),
  };
  const service = new ActivePassengerContactService(
    { query } as never,
    storage as never,
  );
  expect((await service.load("driver", "trip", ["b", "b"])).get("b")).toEqual({
    passengerPhone: "0901234567",
    passengerAvatarUrl: "signed-avatar",
  });
  await service.load("driver", "trip", ["b"]);
  expect(query.mock.calls[0][0]).toContain("t.driver_id=$2");
  expect(query.mock.calls[0][0]).toContain("b.status='CONFIRMED'");
  expect(query.mock.calls[0][1]).toEqual(["trip", "driver", ["b"]]);
  expect(storage.getReadSasUrl).toHaveBeenCalledTimes(1);
});
it("returns no contact data when authorization yields no bookings", async () => {
  const storage = { getReadSasUrl: jest.fn() };
  const service = new ActivePassengerContactService(
    { query: async () => [] } as never,
    storage as never,
  );
  expect((await service.load("stranger", "trip", ["b"])).size).toBe(0);
  expect(storage.getReadSasUrl).not.toHaveBeenCalled();
});
