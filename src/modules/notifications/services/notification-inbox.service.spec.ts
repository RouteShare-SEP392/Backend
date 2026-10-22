import { NotificationInbox } from './notification-inbox.service';

describe('NotificationInbox.markRead', () => {
  it('returns the current user notification after marking it read', async () => {
    const query = jest.fn().mockResolvedValue([{id: 'n', booking_id: 'b', title: 'T', body: 'B',
      created_at: new Date(), read_at: new Date()}]);
    const inbox = new NotificationInbox({query} as never);
    await expect(inbox.markRead('user', 'n')).resolves.toMatchObject({id: 'n', bookingId: 'b'});
    expect(query.mock.calls[0][1]).toEqual(['n', 'user']);
  });
});
