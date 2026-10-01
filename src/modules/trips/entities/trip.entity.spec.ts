import { Trip } from './trip.entity';
import { TripStop } from './trip-stop.entity';
import { TripPricing } from './trip-pricing.entity';
import { TripStatus } from '../enums/trip-status.enum';
import { StopType } from '../enums/stop-type.enum';
import { LuggageCapacity } from '../enums/luggage-capacity.enum';

describe('Trip Entities', () => {
  it('should instantiate Trip with default values and relations', () => {
    const trip = new Trip();
    trip.id = 'trip-1';
    trip.driverId = 'driver-1';
    trip.vehicleId = 'vehicle-1';
    trip.departureTime = new Date('2026-10-01T08:00:00Z');
    trip.estimatedArrivalTime = new Date('2026-10-01T09:00:00Z');
    trip.totalSeatsOffered = 3;
    trip.availableSeats = 3;
    trip.luggageAllowed = LuggageCapacity.MEDIUM;
    trip.isInstantBooking = false;
    trip.totalDistanceKm = 30.5;
    trip.totalDurationMinutes = 60;
    trip.status = TripStatus.PUBLISHED;

    const stopOrigin = new TripStop();
    stopOrigin.id = 'stop-1';
    stopOrigin.tripId = trip.id;
    stopOrigin.sequenceOrder = 0;
    stopOrigin.stopName = 'Bến xe Miền Đông';
    stopOrigin.stopAddress = '292 Đinh Bộ Lĩnh, Bình Thạnh';
    stopOrigin.stopType = StopType.ORIGIN;
    stopOrigin.latitude = 10.8142;
    stopOrigin.longitude = 106.7118;
    stopOrigin.plannedArrivalTime = trip.departureTime;
    stopOrigin.plannedDepartureTime = trip.departureTime;

    const pricing = new TripPricing();
    pricing.id = 'pricing-1';
    pricing.tripId = trip.id;
    pricing.baseCostPerKm = 1200;
    pricing.totalEstimatedFare = 36600;

    trip.stops = [stopOrigin];
    trip.pricing = pricing;

    expect(trip.id).toBe('trip-1');
    expect(trip.totalSeatsOffered).toBe(3);
    expect(trip.stops).toHaveLength(1);
    expect(trip.stops[0].stopType).toBe(StopType.ORIGIN);
    expect(trip.pricing.baseCostPerKm).toBe(1200);
  });
});
