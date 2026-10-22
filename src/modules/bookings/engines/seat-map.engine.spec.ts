import { buildSeatMap } from './seat-map.engine';

describe('driver seat map', () => {
  const legs = [{id: 'leg', fromLabel: 'A', toLabel: 'D'}];
  it('splits at passenger points and frees seats at alighting', () => {
    const rows = buildSeatMap(3, legs, [
      {tripLegId: 'leg', startFraction: '0', endFraction: '0.5', seatsBooked: 2, pickupLabel: 'A', dropoffLabel: 'B'},
      {tripLegId: 'leg', startFraction: '0.5', endFraction: '0.8', seatsBooked: 1, pickupLabel: 'B', dropoffLabel: 'C'},
    ]);
    expect(rows.map(r => [r.fromLabel, r.toLabel, r.availableSeats])).toEqual([
      ['A', 'B', 1], ['B', 'C', 2], ['C', 'D', 3],
    ]);
  });
  it('counts overlapping parties and retains empty published legs', () => {
    const rows = buildSeatMap(3, [...legs, {id: 'next', fromLabel: 'D', toLabel: 'E'}], [
      {tripLegId: 'leg', startFraction: '0.2', endFraction: '0.9', seatsBooked: 1, pickupLabel: 'B', dropoffLabel: 'C'},
      {tripLegId: 'leg', startFraction: '0.4', endFraction: '1', seatsBooked: 2, pickupLabel: 'X', dropoffLabel: 'D'},
    ]);
    expect(rows.map(r => r.availableSeats)).toEqual([3, 2, 0, 1, 3]);
  });
});
