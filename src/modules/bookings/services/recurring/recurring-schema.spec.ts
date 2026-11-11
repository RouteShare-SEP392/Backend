jest.mock('@nestjs/bullmq',()=>({InjectQueue:()=>()=>{}}));
import { Test } from '@nestjs/testing';
import { GraphQLSchemaBuilderModule, GraphQLSchemaFactory } from '@nestjs/graphql';
import { parse, validate } from 'graphql';
import { RecurringTripsResolver } from '../../../trips/recurring-trips.resolver';
import { RecurringEnrollmentsResolver } from '../../recurring-enrollments.resolver';
import { RecurringAdminResolver } from '../../../trips/recurring-admin.resolver';
it('builds the real code-first recurring API and rejects a client ownership override',async()=>{
  const module=await Test.createTestingModule({imports:[GraphQLSchemaBuilderModule]}).compile();
  try {
    const schema=await module.get(GraphQLSchemaFactory).create([RecurringTripsResolver,RecurringEnrollmentsResolver,RecurringAdminResolver]);
    expect(validate(schema,parse(`mutation {stopRecurringEnrollment(input:{enrollmentId:"a",clientRequestId:"b",expectedVersion:1,userId:"other"}) {id}}`))).toHaveLength(1);
    expect(validate(schema,parse(`query {myRecurringEnrollments {items {id mode scope {weekdays seatsBooked}}} }`))).toHaveLength(0);
  } finally {await module.close();}
});
