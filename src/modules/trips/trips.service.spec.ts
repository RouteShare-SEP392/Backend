import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TripsService } from './trips.service';
import { RoutingService } from '../../core/routing/routing.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { VerificationStatus } from '../../common/enums/verification-status.enum';
import { TripStatus } from './enums/trip-status.enum';
import { StopType } from './enums/stop-type.enum';

describe('TripsService', () => {
  let service: TripsService;
  let vehiclesService: VehiclesService;
  let mockGetMany: jest.Mock;

  const mockVehicle: any = {
    id: 'vehicle-123',
    driverProfile: {
      userId: 'driver-123',
    },
    seatCapacity: 5,
    verificationStatus: VerificationStatus.APPROVED,
    isActive: true,
  };

  const mockRouteResult: any = {
    distanceMeters: 20000,
    distanceKm: 20,
    durationSeconds: 1800,
    durationMinutes: 30,
    polyline: 'mock_polyline',
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TripsService,
        {
          provide: VehiclesService,
          useValue: {
            findVehicleById: jest.fn().mockResolvedValue(mockVehicle),
          },
        },
        {
          provide: RoutingService,
          useValue: {
            computeRoute: jest.fn().mockResolvedValue(mockRouteResult),
          },
        },
        {
          provide: DataSource,
          useFactory: () => {
            mockGetMany = jest.fn().mockResolvedValue([]);
            const queryBuilder = {
              innerJoinAndSelect: jest.fn().mockReturnThis(),
              leftJoinAndSelect: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              andWhere: jest.fn().mockReturnThis(),
              orderBy: jest.fn().mockReturnThis(),
              getMany: mockGetMany,
            };
            return {
              transaction: jest.fn(async (cb) => {
                const mockEntityManager = {
                  create: jest.fn((entityClass, data) => ({ ...data })),
                  save: jest.fn((entityClassOrData, maybeData) => {
                    const data = maybeData ?? entityClassOrData;
                    if (Array.isArray(data)) {
                      return Promise.resolve(
                        data.map((item, idx) => ({ id: `stop-${idx}`, ...item })),
                      );
                    }
                    return Promise.resolve({ id: 'trip-123', ...data });
                  }),
                };
                return cb(mockEntityManager);
              }),
              getRepository: jest.fn(() => ({
                find: jest.fn(),
                findOne: jest.fn(),
                createQueryBuilder: jest.fn(() => queryBuilder),
              })),
            };
          },
        },
      ],
    }).compile();

    service = module.get<TripsService>(TripsService);
    vehiclesService = module.get<VehiclesService>(VehiclesService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should reject trip creation if vehicle is not approved', async () => {
    jest.spyOn(vehiclesService, 'findVehicleById').mockResolvedValueOnce({
      ...mockVehicle,
      verificationStatus: VerificationStatus.PENDING,
    });

    const input = {
      vehicleId: 'vehicle-123',
      departureTime: new Date(Date.now() + 3600000),
      totalSeatsOffered: 3,
      origin: { stopName: 'A', stopAddress: 'A', latitude: 10, longitude: 106 },
      destination: { stopName: 'B', stopAddress: 'B', latitude: 10.1, longitude: 106.1 },
      costPerKm: 1200,
    };

    await expect(service.createTrip('driver-123', input as any)).rejects.toThrow(ForbiddenException);
  });

  it('should reject trip creation if vehicle is inactive', async () => {
    jest.spyOn(vehiclesService, 'findVehicleById').mockResolvedValueOnce({
      ...mockVehicle,
      isActive: false,
    });

    const input = {
      vehicleId: 'vehicle-123',
      departureTime: new Date(Date.now() + 3600000),
      totalSeatsOffered: 3,
      origin: { stopName: 'A', stopAddress: 'A', latitude: 10, longitude: 106 },
      destination: { stopName: 'B', stopAddress: 'B', latitude: 10.1, longitude: 106.1 },
      costPerKm: 1200,
    };

    await expect(service.createTrip('driver-123', input as any)).rejects.toThrow(ForbiddenException);
  });

  it('should reject trip creation if seats offered exceeds vehicle seat capacity minus 1', async () => {
    const input = {
      vehicleId: 'vehicle-123',
      departureTime: new Date(Date.now() + 3600000),
      totalSeatsOffered: 5, // Vehicle has 5 seats, max allowed is 4 (seatCapacity - 1)
      origin: { stopName: 'A', stopAddress: 'A', latitude: 10, longitude: 106 },
      destination: { stopName: 'B', stopAddress: 'B', latitude: 10.1, longitude: 106.1 },
      costPerKm: 1200,
    };

    await expect(service.createTrip('driver-123', input as any)).rejects.toThrow(BadRequestException);
  });

  it('should reject trip creation if departure time is in the past', async () => {
    const input = {
      vehicleId: 'vehicle-123',
      departureTime: new Date(Date.now() - 3600000), // In the past
      totalSeatsOffered: 3,
      origin: { stopName: 'A', stopAddress: 'A', latitude: 10, longitude: 106 },
      destination: { stopName: 'B', stopAddress: 'B', latitude: 10.1, longitude: 106.1 },
      costPerKm: 1200,
    };

    await expect(service.createTrip('driver-123', input as any)).rejects.toThrow(BadRequestException);
  });

  it('should successfully compute route and create trip with stops and pricing', async () => {
    const departureTime = new Date(Date.now() + 3600000);
    const input = {
      vehicleId: 'vehicle-123',
      departureTime,
      totalSeatsOffered: 3,
      origin: { stopName: 'Điểm đón', stopAddress: 'Địa chỉ đón', latitude: 10, longitude: 106 },
      destination: { stopName: 'Điểm trả', stopAddress: 'Địa chỉ trả', latitude: 10.1, longitude: 106.1 },
      costPerKm: 1200,
    };

    const trip = await service.createTrip('driver-123', input as any);

    expect(trip).toBeDefined();
    expect(trip.id).toBe('trip-123');
    expect(trip.totalDistanceKm).toBe(20);
    expect(trip.availableSeats).toBe(3);
    expect(trip.totalDurationMinutes).toBe(30);
  });

  describe('searchTrips', () => {
    const passengerOrigin = { latitude: 10.77, longitude: 106.69 };
    const passengerDestination = { latitude: 10.78, longitude: 106.7 };
    const departureTime = new Date('2026-10-01T07:30:00.000Z');

    const publishedTrip = {
      id: 'trip-search-1',
      status: TripStatus.PUBLISHED,
      availableSeats: 2,
      departureTime,
      totalDistanceKm: 25,
      driver: { id: 'd1', fullName: 'Driver A' },
      vehicle: { id: 'v1', make: 'Toyota', model: 'Vios', plateNumber: '51A-12345' },
      stops: [
        {
          stopType: StopType.ORIGIN,
          stopName: 'FPT HCM',
          stopAddress: 'FPT HCM',
          latitude: 10.7701,
          longitude: 106.6901,
        },
        {
          stopType: StopType.DESTINATION,
          stopName: 'Bến Thành',
          stopAddress: 'Bến Thành',
          latitude: 10.7801,
          longitude: 106.7001,
        },
      ],
    };

    it('should return trips within pickup/dropoff radius and time window', async () => {
      mockGetMany.mockResolvedValueOnce([publishedTrip]);

      const results = await service.searchTrips({
        origin: passengerOrigin,
        destination: passengerDestination,
        departureTime,
        seatsNeeded: 1,
        timeWindowMinutes: 60,
        maxPickupRadiusKm: 10,
        maxDropoffRadiusKm: 10,
      });

      expect(results).toHaveLength(1);
      expect(results[0].trip.id).toBe('trip-search-1');
      expect(results[0].nearestPickupLabel).toBe('FPT HCM');
      expect(results[0].nearestPickupDistanceKm).toBeLessThan(1);
      expect(results[0].isBestMatch).toBe(true);
    });

    it('should exclude trips when pickup is too far from passenger origin', async () => {
      mockGetMany.mockResolvedValueOnce([
        {
          ...publishedTrip,
          stops: [
            {
              ...publishedTrip.stops[0],
              latitude: 10.9,
              longitude: 106.9,
            },
            publishedTrip.stops[1],
          ],
        },
      ]);

      const results = await service.searchTrips({
        origin: passengerOrigin,
        destination: passengerDestination,
        departureTime,
        seatsNeeded: 1,
        maxPickupRadiusKm: 5,
        maxDropoffRadiusKm: 10,
      });

      expect(results).toHaveLength(0);
    });
  });
});
