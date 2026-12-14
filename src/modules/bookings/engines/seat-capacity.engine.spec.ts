import { buildLegSpans, minimumAvailableSeats } from './seat-capacity.engine';

const legs = [{ id: 'ab', sequenceOrder: 0 }, { id: 'bc', sequenceOrder: 1 }, { id: 'cd', sequenceOrder: 2 }];

describe('partial route seat capacity', () => {
  it('charges capacity only on intervals actually shared by passengers', () => {
    const first = buildLegSpans({ tripLegId: 'ab', sequenceOrder: 0, fraction: '0.000000000' }, { tripLegId: 'bc', sequenceOrder: 1, fraction: '0.500000000' }, legs);
    const second = buildLegSpans({ tripLegId: 'bc', sequenceOrder: 1, fraction: '0.250000000' }, { tripLegId: 'cd', sequenceOrder: 2, fraction: '1.000000000' }, legs);
    expect(minimumAvailableSeats(3, second, first.map(span => ({ ...span, seatsBooked: 2 })))).toBe(1);
    expect(minimumAvailableSeats(3, [{ tripLegId: 'bc', startFraction: '0.500000000', endFraction: '1.000000000' }], first.map(span => ({ ...span, seatsBooked: 2 })))).toBe(3);
  });

  it('rejects a positive interval rounded into one route position', () => {
    expect(() => buildLegSpans({ tripLegId: 'bc', sequenceOrder: 1, fraction: '0.500000000' }, { tripLegId: 'bc', sequenceOrder: 1, fraction: '0.500000000' }, legs)).toThrow();
  });

  it('handles single-seat motorbike capacity and rejects reversed or malformed fractions', () => {
    const span = buildLegSpans({ tripLegId: 'ab', sequenceOrder: 0, fraction: '0.000000000' }, { tripLegId: 'ab', sequenceOrder: 0, fraction: '1.000000000' }, legs);
    expect(minimumAvailableSeats(1, span, span.map(s => ({ ...s, seatsBooked: 1 })))).toBe(0);
    expect(() => buildLegSpans({ tripLegId: 'cd', sequenceOrder: 2, fraction: '0.500000000' }, { tripLegId: 'ab', sequenceOrder: 0, fraction: '0.500000000' }, legs)).toThrow();
    expect(() => buildLegSpans({ tripLegId: 'ab', sequenceOrder: 0, fraction: 'bad' }, { tripLegId: 'ab', sequenceOrder: 0, fraction: '1.000000000' }, legs)).toThrow();
  });
});
