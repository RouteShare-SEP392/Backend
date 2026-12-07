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

  const rider = (endFraction: string, dropoffRouteMeters: number) => ({
    tripLegId: 'leg', startFraction: '0', endFraction, dropoffRouteMeters,
    seatsBooked: 1, pickupLabel: 'A', dropoffLabel: 'Khu điểm trả',
  });

  it('groups three nearby dropoffs ending at the destination and retains peak occupancy', () => {
    const rows = buildSeatMap(3, legs, [rider('0.99', 9900), rider('0.997', 9970), rider('1', 10000)]);
    expect(rows).toEqual([{
      tripLegId: 'leg', startFraction: '0.000000000', endFraction: '1.000000000',
      fromLabel: 'A', toLabel: 'D', reservedSeats: 3, availableSeats: 0,
    }]);
  });

  it('caps the full cluster at 100 m instead of chaining gaps and preserves a later empty leg tail', () => {
    const rows = buildSeatMap(3, legs, [rider('0.980', 9800), rider('0.986', 9860), rider('0.992', 9920)]);
    expect(rows.map(r => [r.endFraction, r.availableSeats])).toEqual([
      ['0.986000000', 0], ['0.992000000', 2], ['1.000000000', 3],
    ]);
  });

  it('keeps pickups visible between nearby dropoffs', () => {
    const rows = buildSeatMap(3, legs, [
      rider('0.990', 9900), rider('1', 10000),
      { ...rider('1', 10000), startFraction: '0.995', pickupLabel: 'Điểm đón' },
    ]);
    expect(rows.map(r => r.toLabel)).toEqual(['Khu điểm trả', 'Điểm đón', 'D']);
  });
});
