import { Args, GraphQLSchemaBuilderModule, GraphQLSchemaFactory, Query, Resolver } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import { graphql } from 'graphql';
import { SearchTripsInput } from './search-trips.input';

@Resolver()
class SearchInputContractResolver {
  @Query(() => String)
  searchContract(@Args('input') input: SearchTripsInput): string {
    return 'ok';
  }
}

describe('SearchTripsInput GraphQL contract', () => {
  it('accepts omitted and null radii so the service can apply admin policy', async () => {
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
      for (const radii of [{}, { maxPickupRadiusKm: null, maxDropoffRadiusKm: null }]) {
        const result = await graphql({
          schema,
          source: 'query($input: SearchTripsInput!) { searchContract(input: $input) }',
          variableValues: { input: { ...base, ...radii } },
          rootValue: { searchContract: () => 'ok' },
        });
        expect(result.errors).toBeUndefined();
        expect(result.data?.searchContract).toBe('ok');
      }
    } finally {
      await module.close();
    }
  });
});
