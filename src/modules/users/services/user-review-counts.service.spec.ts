import { DataSource } from 'typeorm';
import { UserReviewCountsService } from './user-review-counts.service';

it('batches both roles and repeated users in one request, preserving zero reviews', async () => {
  const query = jest
    .fn()
    .mockResolvedValue([{ id: 'a', driver: '2', passenger: '1' }]);
  const service = new UserReviewCountsService({
    query,
  } as unknown as DataSource);
  const load = service.createLoader();
  const [a, b, again] = await Promise.all([load('a'), load('b'), load('a')]);
  expect(a).toEqual({ driver: 2, passenger: 1 });
  expect(b).toEqual({ driver: 0, passenger: 0 });
  expect(again).toBe(a);
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][1]).toEqual([['a', 'b']]);
  expect(query.mock.calls[0][0]).toContain("role='AS_DRIVER'");
  expect(query.mock.calls[0][0]).toContain("role='AS_PASSENGER'");
  expect(query.mock.calls[0][0]).toContain('rating BETWEEN 1 AND 5');
});

it('does not reuse cached counts across requests or mask database failures as zero', async () => {
  const query = jest
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: 'a', driver: '1', passenger: '0' }])
    .mockRejectedValueOnce(new Error('db unavailable'));
  const service = new UserReviewCountsService({
    query,
  } as unknown as DataSource);
  expect(await service.createLoader()('a')).toEqual({
    driver: 0,
    passenger: 0,
  });
  expect(await service.createLoader()('a')).toEqual({
    driver: 1,
    passenger: 0,
  });
  await expect(service.createLoader()('a')).rejects.toThrow('db unavailable');
});
