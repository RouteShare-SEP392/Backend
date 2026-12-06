import { AssistantSearchService } from './assistant-search.service';
import { estimateFareDetails } from '../../bookings/engines/repeat-passenger-discount.engine';

describe('AssistantSearchService', () => {
  const now = Date.parse('2026-11-25T01:00:00Z');
  const pickup = { placeId: 'a', label: 'Bến Thành', latitude: 10.77, longitude: 106.69 };
  const dropoff = { placeId: 'b', label: 'Biên Hòa', latitude: 10.95, longitude: 106.82 };
  const draft = { pickupText: pickup.label, destinationText: dropoff.label, departureText: '8 giờ sáng mai', seatsNeeded: 2 };

  it('requires an offered choice and preserves authoritative search order and owner', async () => {
    const geocoding = {
      searchPlaces: jest.fn().mockResolvedValue([pickup, { ...pickup, placeId: 'other', label: 'Phường Bến Thành' }]),
      getPlaceDetail: jest.fn(),
    };
    const fare = estimateFareDetails('17400.00', 10, '10');
    const hits = ['first', 'second'].map(id => ({
      trip: { id }, plannedPickupTime: new Date(now), availableSeatsOnSegment: 2,
      ...(id === 'first' ? fare : {}),
    }));
    const trips = { search: jest.fn().mockResolvedValue(hits) };
    const service = new AssistantSearchService(geocoding as never, trips as never, { createLoader: jest.fn() } as never);
    const state = { confirmed: { DESTINATION: dropoff } };
    const first = await service.progress('owner', draft, state, now);
    expect(first.placeChoices?.map(place => place.placeId)).toEqual(['a', 'other']);
    expect(await service.select(state, first.choiceId!, 'unoffered')).toBe(false);
    expect(trips.search).not.toHaveBeenCalled();
    expect(await service.select(state, first.choiceId!, pickup.placeId)).toBe(true);
    const result = await service.progress('owner', draft, state, now);
    expect(result.results?.map(match => match.tripId)).toEqual(['first', 'second']);
    expect(result.results?.[0]).toMatchObject({
      estimatedTotalAmount: fare.estimatedTotalAmount,
      estimatedFareDetails: fare.estimatedFareDetails,
      repeatPassengerDiscountPercent: 10,
    });
    expect(result.results?.[1].estimatedFareDetails).toBeUndefined();
    expect(trips.search).toHaveBeenCalledWith(expect.objectContaining({
      origin: { latitude: 10.77, longitude: 106.69 },
      departureTime: new Date('2026-11-26T01:00:00Z'), seatsNeeded: 2,
    }), 'owner');
  });

  it.each(['8 giờ', 'sáng mai', '08:00 31/11/2026'])('asks for a concrete departure for %s', async departureText => {
    const trips = { search: jest.fn() };
    const service = new AssistantSearchService({} as never, trips as never, { createLoader: jest.fn() } as never);
    const outcome = await service.progress('owner', { ...draft, departureText }, {
      confirmed: { PICKUP: pickup, DESTINATION: dropoff },
    }, now);
    expect(outcome.pendingField).toBe('DEPARTURE');
    expect(trips.search).not.toHaveBeenCalled();
  });
});
