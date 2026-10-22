jest.mock('@nestjs/bullmq', () => ({InjectQueue: () => () => {}}));
import { PendingBookingExpiryService } from './pending-booking-expiry.service';

describe('PendingBookingExpiryService', () => {
  it('bounds a scan and lets the command service serialize expiry', async () => {
    const query = jest.fn().mockResolvedValue([{id: 'a'}, {id: 'b'}]);
    const expireDue = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const worker = new PendingBookingExpiryService({query} as never, {expireDue} as never);
    await expect(worker.processBatch(50)).resolves.toBe(1);
    expect(query.mock.calls[0][1]).toEqual([50, null, null]);
    expect(expireDue).toHaveBeenCalledTimes(2);
  });
  it('advances past failed rows so later overdue requests are not starved', async () => {
    const query = jest.fn().mockResolvedValueOnce([{id: 'a', expires_at: new Date('2029-01-01')}])
      .mockResolvedValueOnce([{id: 'b', expires_at: new Date('2029-01-02')}]);
    const expireDue = jest.fn().mockRejectedValueOnce(new Error('poison')).mockResolvedValueOnce(true);
    const worker = new PendingBookingExpiryService({query} as never, {expireDue} as never);
    await expect(worker.processBatch(1)).resolves.toBe(0);
    await expect(worker.processBatch(1)).resolves.toBe(1);
    expect(query.mock.calls[1][1]).toEqual([1, new Date('2029-01-01'), 'a']);
  });
});
