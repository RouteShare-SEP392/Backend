import { Args, GraphQLSchemaBuilderModule, GraphQLSchemaFactory, Query, Resolver } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import { graphql } from 'graphql';
import { SearchTripsInput } from './search-trips.input';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';

@Resolver()
class SearchInputContractResolver {
  @Query(() => String)
  searchContract(@Args('input') input: SearchTripsInput): string {
    return input ? 'ok' : 'missing';
  }
}

describe('SearchTripsInput GraphQL contract', () => {
  it('passes omitted and null search limits through without GraphQL defaults', async () => {
    const module = await Test.createTestingModule({
      imports: [GraphQLSchemaBuilderModule],
    }).compile();
    try {
      const schema = await module.get(GraphQLSchemaFactory).create([SearchInputContractResolver]);
      const base = {
        origin: { latitude: 10, longitude: 106 },
        destination: { latitude: 11, longitude: 107 },
        departureTime: '2026-10-20T01:00:00.000Z',
      };
      for (const limits of [
        {},
        { maxPickupRadiusKm: null, maxDropoffRadiusKm: null, timeWindowMinutes: null },
        { vehicleTypes: [VehicleType.CAR_4_SEATS, VehicleType.CAR_7_SEATS] },
      ]) {
        const searchContract = jest.fn((_args: { input: SearchTripsInput }) => 'ok');
        const result = await graphql({
          schema,
          source: 'query($input: SearchTripsInput!) { searchContract(input: $input) }',
          variableValues: { input: { ...base, ...limits } },
          rootValue: { searchContract },
        });
        expect(result.errors).toBeUndefined();
        expect(result.data?.searchContract).toBe('ok');
        expect(searchContract).toHaveBeenCalledWith({ input: expect.objectContaining({ ...limits, seatsNeeded: 1 }) }, undefined, expect.anything());
        expect(searchContract.mock.calls[0][0].input.timeWindowMinutes).toBe(limits.timeWindowMinutes);
      }
    } finally {
      await module.close();
    }
  });
});
