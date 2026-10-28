import {
  buildPassengerBehaviorProfile,
  scoreBehaviorMatch,
  vietnamHour,
} from './passenger-search-behavior.engine';

describe('passenger-search-behavior.engine', () => {
  it('builds centroid and medians from history', () => {
    const profile = buildPassengerBehaviorProfile([
      {
        pickupLatitude: 10,
        pickupLongitude: 106,
        dropoffLatitude: 10.5,
        dropoffLongitude: 106.5,
        seatsBooked: 1,
        plannedPickupTime: new Date('2026-10-01T01:00:00.000Z'),
      },
      {
        pickupLatitude: 10.2,
        pickupLongitude: 106.2,
        dropoffLatitude: 10.7,
        dropoffLongitude: 106.7,
        seatsBooked: 2,
        plannedPickupTime: new Date('2026-10-02T03:00:00.000Z'),
      },
    ]);
    expect(profile?.sampleCount).toBe(2);
    expect(profile?.centroidPickupLat).toBeCloseTo(10.1);
    expect(profile?.medianSeats).toBe(1.5);
  });

  it('prefers matches aligned with learned corridor', () => {
    const profile = buildPassengerBehaviorProfile([
      {
        pickupLatitude: 10.77,
        pickupLongitude: 106.66,
        dropoffLatitude: 10.81,
        dropoffLongitude: 106.69,
        seatsBooked: 1,
        plannedPickupTime: new Date('2026-10-01T00:00:00.000Z'),
      },
    ])!;
    const base = {
      plannedPickupTime: new Date('2026-10-03T00:00:00.000Z'),
      nearestPickupDistanceKm: 1,
      nearestDropoffDistanceKm: 1,
      seatsNeeded: 1,
    };
    const closer = scoreBehaviorMatch(profile, {
      ...base,
      pickupLatitude: 10.775,
      pickupLongitude: 106.665,
      dropoffLatitude: 10.812,
      dropoffLongitude: 106.692,
    });
    const farther = scoreBehaviorMatch(profile, {
      ...base,
      pickupLatitude: 10.9,
      pickupLongitude: 106.9,
      dropoffLatitude: 11,
      dropoffLongitude: 107,
    });
    expect(closer).toBeGreaterThan(farther);
  });

  it('maps UTC to Vietnam hour', () => {
    expect(vietnamHour(new Date('2026-10-01T00:00:00.000Z'))).toBe(7);
  });
});
