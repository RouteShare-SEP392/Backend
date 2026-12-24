import { WalkingService } from './walking.service';
it('shares directed paths across pairs, concurrent sessions and previews', async () => {
  const svc = new WalkingService({ get: () => 'test' } as any);
  const provider = jest
    .spyOn(svc as any, 'directions')
    .mockResolvedValue({ meters: 100, seconds: 80, polyline: 'abcd' });
  const p = (latitude: number) => ({ latitude, longitude: 106 });
  const search = async () => {
    const load = svc.session();
    await Promise.all(
      [1, 2, 3].flatMap((a) => [4, 5].flatMap((b) => [load(p(0), p(a)), load(p(b), p(6))])),
    );
  };
  await Promise.all([search(), search()]);
  expect(provider).toHaveBeenCalledTimes(5);
  await search();
  expect(provider).toHaveBeenCalledTimes(5);
  await svc.session()(p(0), p(7));
  expect(provider).toHaveBeenCalledTimes(6);
  await svc.session()(p(7), p(0));
  expect(provider).toHaveBeenCalledTimes(7);
});
it('limits cold paths, reuses successes, expires cache and retries unavailable paths', async () => {
  const svc = new WalkingService({ get: () => 'test' } as any);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(100);
  const provider = jest
    .spyOn(svc as any, 'directions')
    .mockResolvedValue({ meters: 100, seconds: 80, polyline: 'abcd' });
  const p = (longitude: number) => ({ latitude: 10, longitude });
  try {
    const request = svc.session();
    const results = await Promise.all(
      Array.from({ length: 49 }, (_, i) => request(p(0), p(i + 1))),
    );
    expect(provider).toHaveBeenCalledTimes(48);
    expect(results[48]).toBeUndefined();
    clock.mockReturnValue(300101);
    provider.mockResolvedValueOnce(undefined);
    expect(await svc.session()(p(0), p(1))).toBeUndefined();
    expect(await svc.session()(p(0), p(1))).toBeDefined();
    expect(provider).toHaveBeenCalledTimes(50);
  } finally {
    clock.mockRestore();
  }
});
