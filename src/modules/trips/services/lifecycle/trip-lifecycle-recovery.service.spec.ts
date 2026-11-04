jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => {} }));
import { TripLifecycleRecovery } from './trip-lifecycle-recovery.service';
import { TripNoShowService } from './trip-no-show.service';
import { JOB_TRIP_LIFECYCLE_RECOVERY } from '../../queues/trip-lifecycle.constants';
it('registers one persistent scheduler every minute with bounded retention and retry', async () => {
  const queue = { upsertJobScheduler: jest.fn() };
  await new TripLifecycleRecovery(queue as never).onModuleInit();
  expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
    'trip-lifecycle-recovery',
    { every: 60000 },
    expect.objectContaining({
      name: JOB_TRIP_LIFECYCLE_RECOVERY,
      opts: expect.objectContaining({ attempts: 3 }),
    }),
  );
});
it('reconciles a bounded database-clock batch and continues after one trip fails', async () => {
  const db = {
    query: jest.fn(async (_sql: string, _params?: unknown[]) => [
      { id: 'bad' },
      { id: 'good' },
    ]),
  };
  const service = new TripNoShowService(db as never, {} as never, {} as never);
  const check = jest
    .spyOn(service, 'check')
    .mockRejectedValueOnce(new Error('broken trip'))
    .mockResolvedValueOnce();
  await expect(service.recover()).rejects.toThrow('1 chuyến');
  expect(check.mock.calls).toEqual([['bad'], ['good']]);
  expect(db.query).toHaveBeenCalledWith(
    expect.stringContaining("status='PUBLISHED'"),
    [900000],
  );
  expect(db.query.mock.calls[0][0]).toContain('LIMIT 100');
  expect(db.query.mock.calls[0][0]).toContain('clock_timestamp()');
});
