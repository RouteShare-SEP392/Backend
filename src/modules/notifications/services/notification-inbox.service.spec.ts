import { NotificationInbox } from "./notification-inbox.service";

describe("NotificationInbox.markRead", () => {
  it("returns the current user notification after marking it read", async () => {
    const readAt = new Date();
    const query = jest
      .fn()
      .mockResolvedValue([
        [
          {
            id: "n",
            booking_id: "b",
            trip_id: "t",
            title: "T",
            body: "B",
            created_at: new Date(),
            read_at: readAt,
          },
        ],
        1,
      ]);
    const inbox = new NotificationInbox({ query } as never);
    await expect(inbox.markRead("user", "n")).resolves.toMatchObject({
      id: "n",
      bookingId: "b",
      tripId: "t",
      readAt,
    });
    expect(query.mock.calls[0][1]).toEqual(["n", "user"]);
  });
  it("rejects a missing or foreign-owned notification instead of mapping the empty row array", async () => {
    const query = jest.fn().mockResolvedValue([[], 0]);
    const inbox = new NotificationInbox({ query } as never);
    await expect(inbox.markRead("other-user", "n")).rejects.toThrow(
      "Không tìm thấy thông báo.",
    );
    expect(query.mock.calls[0][0]).toContain("WHERE id=$1 AND recipient_id=$2");
    expect(query.mock.calls[0][1]).toEqual(["n", "other-user"]);
  });
});
