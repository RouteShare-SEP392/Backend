import { ApolloDriver } from '@nestjs/apollo';
import { INestApplication } from '@nestjs/common';
import { GraphQLModule, Query, Resolver } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';

@Resolver()
class SmokeResolver {
  @Query(() => String)
  graphqlSmoke(): string {
    return 'ready';
  }
}

describe('GraphQL HTTP adapter', () => {
  it('starts the Nest Express adapter and serves a GraphQL request', async () => {
    const module = await Test.createTestingModule({
      imports: [GraphQLModule.forRoot({ driver: ApolloDriver, autoSchemaFile: true, playground: false })],
      providers: [SmokeResolver],
    }).compile();
    const app: INestApplication = module.createNestApplication();
    try {
      await app.listen(0, '127.0.0.1');
      const response = await fetch(`${await app.getUrl()}/graphql`, {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: '{ graphqlSmoke }' }),
      });
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ data: { graphqlSmoke: 'ready' } });
    } finally {
      await app.close();
    }
  }, 30000);
});
