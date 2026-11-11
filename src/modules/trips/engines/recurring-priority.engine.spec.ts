import { availableWithPriority } from './recurring-priority.engine';
const span={tripLegId:'leg',startFraction:'0',endFraction:'0.5'};
const rights=[{id:'right',passengerId:'regular',seatsBooked:2,spans:[span],priorityUntil:new Date('2030-01-01')}];
it('protects overlapping admission without turning rights into physical occupancy',()=>{
  expect(availableWithPriority(3,[span],[],rights)).toBe(1);
  expect(availableWithPriority(3,[{...span,startFraction:'0.5',endFraction:'1'}],[],rights)).toBe(3);
  expect(availableWithPriority(3,[span],[],rights,'regular')).toBe(3);
  expect(availableWithPriority(3,[span],[{...span,seatsBooked:1}],rights)).toBe(0);
  expect(availableWithPriority(3,[span],[{...span,seatsBooked:1}],rights,'regular')).toBe(2);
});
