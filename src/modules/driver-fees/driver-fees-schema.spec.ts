import { GraphQLSchemaBuilderModule, GraphQLSchemaFactory } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import { DriverFeesResolver } from './driver-fees.resolver';

describe('Driver fee GraphQL contract', () => {
  it('exposes the report and wallet operations used by the mobile and Admin clients', async () => {
    const module = await Test.createTestingModule({
      imports: [GraphQLSchemaBuilderModule],
    }).compile();
    try {
      const schema = await module.get(GraphQLSchemaFactory).create([DriverFeesResolver]);
      const queries = schema.getQueryType()!.getFields();
      const mutations = schema.getMutationType()!.getFields();
      expect(String(queries.myDriverFeeWallet.type)).toBe('FeeWallet!');
      expect(String(queries.adminPendingDriverFeeTopups.type)).toBe('[FeeTopup!]!');
      for (const query of [queries.myDriverFeeReport, queries.adminDriverFeeReport]) {
        expect(String(query.type)).toBe('FeeReport!');
        expect(String(query.args.find(({ name }) => name === 'date')?.type)).toBe('DateTime!');
      }
      expect(String(mutations.requestDriverFeeTopup.type)).toBe('FeeTopup!');
      expect(String(mutations.adminConfirmDriverFeeTopup.type)).toBe('ID!');
    } finally {
      await module.close();
    }
  });
});
