import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { TripBaselineResolver } from './trip-baseline.resolver';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
it('JWT protects baseline preparation and retrieval; resolver forwards verified owner', async () => {
  expect(Reflect.getMetadata(GUARDS_METADATA, TripBaselineResolver)).toEqual([GqlJwtGuard]);
  const service = {
    prepare: jest.fn(async (...args: any[]) => ({})),
    getView: jest.fn(async (...args: any[]) => ({})),
  };
  const resolver = new TripBaselineResolver(service as any);
  await resolver.prepareTripBaseline('verified', {
    origin: { latitude: 10, longitude: 106 },
    destination: { latitude: 11, longitude: 107 },
  });
  await resolver.tripBaseline('verified', 'id');
  expect(service.prepare.mock.calls[0][0]).toBe('verified');
  expect(service.getView).toHaveBeenCalledWith('verified', 'id');
});
