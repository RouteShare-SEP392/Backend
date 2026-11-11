import { evaluateRecurringConsent, recurringDemandFits } from './recurring-consent.engine';
import { RecurringScope } from '../recurring/recurring-enrollment.types';

const scope: RecurringScope = {
  weekdays:[1],seatsBooked:2,pickup:{latitude:10,longitude:106},dropoff:{latitude:11,longitude:107},
  pickupLabel:'A',dropoffLabel:'B',pickupWindowStart:'23:30',pickupWindowEnd:'00:30',maxCostPerKm:'1200',
};
const dated = {departureWeekday:1,plannedPickupTime:new Date('2026-11-09T17:15:00Z'),costPerKm:'1200',seatsOffered:3,materialScopeChanged:false};
it('accepts an overnight Vietnam pickup using departure weekday and inclusive consent bounds', () => {
  expect(evaluateRecurringConsent(scope,dated)).toEqual({allowed:true});
  expect(evaluateRecurringConsent(scope,{...dated,plannedPickupTime:new Date('2026-11-09T17:30:00Z')})).toEqual({allowed:true});
  expect(evaluateRecurringConsent(scope,{...dated,plannedPickupTime:new Date('2026-11-09T17:31:00Z')})).toEqual({allowed:false,reasonCode:'CONSENT_REQUIRED'});
});
it.each([
  {costPerKm:'1200.01'}, {departureWeekday:2}, {materialScopeChanged:true}, {seatsOffered:1},
])('blocks dates outside consent or capacity %j', (change) => {
  expect(evaluateRecurringConsent(scope,{...dated,...change}).allowed).toBe(false);
});
const demand = (start: string,end: string,seatsBooked=2,weekdays=[1]) => ({
  weekdays,seatsBooked,positions:{pickup:{legIndex:0,fraction:start},dropoff:{legIndex:0,fraction:end}},
});
it('admits non-overlapping standing intervals without counting boundary contact twice', () => {
  expect(recurringDemandFits(2,demand('0.5','1'),[demand('0','0.5')])).toBe(true);
  expect(recurringDemandFits(2,demand('0.25','0.75'),[demand('0','0.5')])).toBe(false);
  expect(recurringDemandFits(2,demand('0','1',2,[2]),[demand('0','1',2,[1])])).toBe(true);
});
it('checks the maximum concurrent demand rather than summing disjoint parties', () => {
  expect(recurringDemandFits(3,demand('0','1',1),[demand('0','0.5'),demand('0.5','1')])).toBe(true);
  expect(recurringDemandFits(3,demand('0','1',2),[demand('0','0.5'),demand('0.5','1')])).toBe(false);
});
