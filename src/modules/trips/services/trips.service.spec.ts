import { TripBaselineService } from '../../maps/services/trip-baseline.service';
import { RouteProximityService } from '../../maps/services/route-proximity.service';
jest.mock('@nestjs/bullmq', () => ({
  Processor: () => () => {},
  WorkerHost: class {
    process() {}
  },
  InjectQueue: () => () => {},
}));

import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TripsService } from './trips.service';
import { TripRoutingService as RoutingService } from '../../maps/services/trip-routing.service';
import { SettingsService } from '../../settings/services/settings.service';
import { resolveSettings } from '../../settings/settings.registry';
import { TripStop } from '../entities/trip-stop.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { TripStatus } from '../enums/trip-status.enum';
import { buildSchema, graphql } from 'graphql';
import { readFileSync } from 'fs';
import { join } from 'path';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';
import { LuggageCapacity } from '../enums/luggage-capacity.enum';
import { StopType } from '../enums/stop-type.enum';

describe('TripsService', () => {
  let service: TripsService;
  let vehiclesService: VehiclesService;
  let mockGetMany: jest.Mock;
  let mockGetOne: jest.Mock;
  let mockAndWhere: jest.Mock;
  let savedStopsRecord: any[] = [];

  const mockVehicle: any = {
    id: 'vehicle-123',
    driverProfileId: 'profile-123',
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
    savedStopsRecord = [];
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {provide:TripBaselineService,useValue:{resolve:jest.fn(async()=>({})),line:jest.fn(()=>({type:"LineString",coordinates:[[106,10],[107,11]]}))}},
        {provide:RouteProximityService,useValue:{validateWaypoints:jest.fn(async()=>{})}},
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
            computeTripRoute: jest.fn(async (origin, destination, waypoints = []) => {
              const points = [origin, ...waypoints, destination];
              return {
                ...mockRouteResult,
                points,
                legs: points.slice(1).map((point, index) => ({
                  sequenceOrder: index,
                  distanceMeters: 20000 / (points.length - 1),
                  durationSeconds: 1800 / (points.length - 1),
                  polyline: 'mock',
                  points: [points[index], point],
                })),
              };
            }),
          },
        },
        {
          provide: SettingsService,
          useValue: {
            getAppSettings: jest.fn().mockResolvedValue(resolveSettings([])),
          },
        },
        {
          provide: DataSource,
          useFactory: () => {
            mockGetMany = jest.fn().mockResolvedValue([]);
            mockGetOne = jest.fn().mockResolvedValue(null);
            const queryBuilder = {
              innerJoinAndSelect: jest.fn().mockReturnThis(),
              leftJoinAndSelect: jest.fn().mockReturnThis(),
              innerJoin: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              andWhere: (mockAndWhere = jest.fn().mockReturnThis()),
              orderBy: jest.fn().mockReturnThis(),
              getMany: mockGetMany,
              getOne: mockGetOne,
            };
            return {
              transaction: jest.fn(async (cb) => {
                const mockEntityManager = {
                  findOne: jest.fn(async (entity) =>
                    entity.name === 'DriverProfile'
                      ? {
                          id: 'profile-123',
                          userId: 'driver-123',
                          verificationStatus: VerificationStatus.APPROVED,
                        }
                      : mockVehicle,
                  ),
                  getRepository: jest.fn(() => ({
                    createQueryBuilder: () => queryBuilder,
                  })),
                  create: jest.fn((entityClass, data) => ({ ...data })),
                  save: jest.fn((entityClassOrData, maybeData) => {
                    const data = maybeData ?? entityClassOrData;
                    if (Array.isArray(data)) {
                      if (entityClassOrData === TripStop) savedStopsRecord = data;
                      return Promise.resolve(
                        data.map((item, idx) => ({
                          id: `stop-${idx}`,
                          ...item,
                        })),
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

  it.each([
    [VehicleType.MOTORBIKE, LuggageCapacity.SMALL],
    [VehicleType.CAR_4_SEATS, LuggageCapacity.MEDIUM],
  ])('uses vehicle-specific default through GraphQL for %s', async (vehicleType, expected) => {
    mockVehicle.vehicleType = vehicleType;
    jest
      .spyOn(vehiclesService, 'findVehicleById')
      .mockResolvedValueOnce({ ...mockVehicle, vehicleType });
    const schema = buildSchema(readFileSync(join(process.cwd(), 'src/schema.gql'), 'utf8'));
    let created: any;
    const result = await graphql({
      schema,
      source: 'mutation($input: CreateTripInput!) { createTrip(input: $input) { id } }',
      variableValues: {
        input: {
          vehicleId: 'vehicle-123',
          departureTime: new Date(Date.now() + 3600000).toISOString(),
          totalSeatsOffered: 1,
          origin: {
            stopName: 'A',
            stopAddress: 'A',
            latitude: 10,
            longitude: 106,
          },
          destination: {
            stopName: 'B',
            stopAddress: 'B',
            latitude: 10.1,
            longitude: 106.1,
          },
          costPerKm: 1200,
        },
      },
      rootValue: {
        createTrip: async ({ input }) => {
          created = await service.createTrip('driver-123', input);
          return created;
        },
      },
    });
    expect(result.errors).toBeUndefined();
    expect(created.luggageAllowed).toBe(expected);
  });

  it.each([LuggageCapacity.MEDIUM, LuggageCapacity.LARGE])(
    'rejects explicit %s on motorbike',
    async (luggageAllowed) => {
      jest.spyOn(vehiclesService, 'findVehicleById').mockResolvedValueOnce({
        ...mockVehicle,
        vehicleType: VehicleType.MOTORBIKE,
      });
      await expect(
        service.createTrip('driver-123', {
          vehicleId: 'vehicle-123',
          totalSeatsOffered: 1,
          luggageAllowed,
        } as any),
      ).rejects.toThrow(BadRequestException);
    },
  );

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
      destination: {
        stopName: 'B',
        stopAddress: 'B',
        latitude: 10.1,
        longitude: 106.1,
      },
      costPerKm: 1200,
    };

    await expect(service.createTrip('driver-123', input as any)).rejects.toThrow(
      ForbiddenException,
    );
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
      destination: {
        stopName: 'B',
        stopAddress: 'B',
        latitude: 10.1,
        longitude: 106.1,
      },
      costPerKm: 1200,
    };

    await expect(service.createTrip('driver-123', input as any)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('should reject trip creation if seats offered exceeds vehicle seat capacity minus 1', async () => {
    const input = {
      vehicleId: 'vehicle-123',
      departureTime: new Date(Date.now() + 3600000),
      totalSeatsOffered: 5,
      origin: { stopName: 'A', stopAddress: 'A', latitude: 10, longitude: 106 },
      destination: {
        stopName: 'B',
        stopAddress: 'B',
        latitude: 10.1,
        longitude: 106.1,
      },
      costPerKm: 1200,
    };

    await expect(service.createTrip('driver-123', input as any)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should reject trip creation if departure time is in the past', async () => {
    const input = {
      vehicleId: 'vehicle-123',
      departureTime: new Date(Date.now() - 3600000),
      totalSeatsOffered: 3,
      origin: { stopName: 'A', stopAddress: 'A', latitude: 10, longitude: 106 },
      destination: {
        stopName: 'B',
        stopAddress: 'B',
        latitude: 10.1,
        longitude: 106.1,
      },
      costPerKm: 1200,
    };

    await expect(service.createTrip('driver-123', input as any)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should reject trip creation if driver or vehicle has a conflicting trip within 30-min buffer', async () => {
    mockGetOne.mockResolvedValueOnce({
      id: 'existing-conflict-trip',
      status: TripStatus.PUBLISHED,
    });

    const departureTime = new Date(Date.now() + 3600000);
    const input = {
      vehicleId: 'vehicle-123',
      departureTime,
      totalSeatsOffered: 3,
      origin: { stopName: 'A', stopAddress: 'A', latitude: 10, longitude: 106 },
      destination: {
        stopName: 'B',
        stopAddress: 'B',
        latitude: 10.1,
        longitude: 106.1,
      },
      costPerKm: 1200,
    };

    await expect(service.createTrip('driver-123', input as any)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should successfully compute route and create trip with stops and pricing', async () => {
    const departureTime = new Date(Date.now() + 3600000);
    const input = {
      vehicleId: 'vehicle-123',
      departureTime,
      totalSeatsOffered: 3,
      origin: {
        stopName: 'Điểm đón',
        stopAddress: 'Địa chỉ đón',
        latitude: 10,
        longitude: 106,
      },
      destination: {
        stopName: 'Điểm trả',
        stopAddress: 'Địa chỉ trả',
        latitude: 10.1,
        longitude: 106.1,
      },
      costPerKm: 1200,
    };

    const trip = await service.createTrip('driver-123', input as any);

    expect(trip).toBeDefined();
    expect(trip.id).toBe('trip-123');
    expect(trip.totalDistanceKm).toBe(20);
    expect(trip.availableSeats).toBe(3);
    expect(trip.totalDurationMinutes).toBe(30);
  });

  it('should support creating trip with intermediate waypoints and assign correct sequences', async () => {
    const departureTime = new Date(Date.now() + 3600000);
    const input = {
      vehicleId: 'vehicle-123',
      departureTime,
      totalSeatsOffered: 3,
      origin: {
        stopName: 'Hà Nội',
        stopAddress: 'Hà Nội',
        latitude: 21.0,
        longitude: 105.8,
      },
      destination: {
        stopName: 'Hải Phòng',
        stopAddress: 'Hải Phòng',
        latitude: 20.8,
        longitude: 106.6,
      },
      baselineRouteId: "id",
      waypoints: [
        {
          stopName: 'Hưng Yên',
          stopAddress: 'Hưng Yên',
          latitude: 20.9,
          longitude: 106.0,
        },
        {
          stopName: 'Hải Dương',
          stopAddress: 'Hải Dương',
          latitude: 20.94,
          longitude: 106.3,
        },
      ],
      costPerKm: 1200,
    };

    const trip = await service.createTrip('driver-123', input as any);

    expect(trip).toBeDefined();
    expect(savedStopsRecord).toHaveLength(4);
    expect(savedStopsRecord[0].sequenceOrder).toBe(0);
    expect(savedStopsRecord[0].stopType).toBe(StopType.ORIGIN);

    expect(savedStopsRecord[1].sequenceOrder).toBe(1);
    expect(savedStopsRecord[1].stopName).toBe('Hưng Yên');
    expect(savedStopsRecord[1].stopType).toBe(StopType.INTERMEDIATE_STOP);

    expect(savedStopsRecord[2].sequenceOrder).toBe(2);
    expect(savedStopsRecord[2].stopName).toBe('Hải Dương');

    expect(savedStopsRecord[3].sequenceOrder).toBe(3);
    expect(savedStopsRecord[3].stopName).toBe('Hải Phòng');
    expect(savedStopsRecord[3].stopType).toBe(StopType.DESTINATION);
  });

  it('rejects publication beyond the seventh following date', async () => {
    await expect(service.createTrip('driver-123', {
      vehicleId: 'vehicle-123', totalSeatsOffered: 1, costPerKm: 1200,
      departureTime: new Date(Date.now() + 9 * 86400000),
    } as any)).rejects.toThrow('7 ngày');
  });

  describe('searchTrips', () => {
    const passengerOrigin = { latitude: 10.77, longitude: 106.69 };
    const passengerDestination = { latitude: 10.78, longitude: 106.7 };
    const departureTime = new Date('2026-10-01T07:30:00.000Z');
    beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(departureTime.getTime() - 3600000));

    it('rejects searches outside the seven following Vietnam dates', async () => {
      await expect(service.searchTrips({ origin: passengerOrigin, destination: passengerDestination,
        departureTime: new Date('2026-10-08T17:00:00Z'), seatsNeeded: 1 } as any)).rejects.toThrow('7 ngày');
    });

    it('clips the pickup time window at the last allowed Vietnam midnight', async () => {
      await service.searchTrips({ origin: passengerOrigin, destination: passengerDestination,
        departureTime: new Date('2026-10-08T16:50:00Z'), seatsNeeded: 1, timeWindowMinutes: 60 } as any);
      expect(mockAndWhere).toHaveBeenCalledWith('pickup_stop.plannedArrivalTime <= :windowEnd', {
        windowEnd: new Date('2026-10-08T16:59:59.999Z'),
      });
    });

    const publishedTrip = {
      id: 'trip-search-1',
      status: TripStatus.PUBLISHED,
      availableSeats: 2,
      departureTime,
      totalDistanceKm: 25,
      driver: { id: 'd1', fullName: 'Driver A' },
      vehicle: {
        id: 'v1',
        make: 'Toyota',
        model: 'Vios',
        plateNumber: '51A-12345',
      },
      stops: [
        {
          sequenceOrder: 0,
          stopType: StopType.ORIGIN,
          stopName: 'FPT HCM',
          stopAddress: 'FPT HCM',
          latitude: 10.7701,
          longitude: 106.6901,
          plannedArrivalTime: departureTime,
        },
        {
          sequenceOrder: 1,
          stopType: StopType.DESTINATION,
          stopName: 'Bến Thành',
          stopAddress: 'Bến Thành',
          latitude: 10.7801,
          longitude: 106.7001,
          plannedArrivalTime: new Date(departureTime.getTime() + 1800000),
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
        maxPickupRadiusKm: 5,
        maxDropoffRadiusKm: 5,
      });

      expect(results).toHaveLength(1);
      expect(results[0].trip.id).toBe('trip-search-1');
      expect(results[0].nearestPickupLabel).toBe('FPT HCM');
      expect(results[0].nearestPickupDistanceKm).toBeLessThan(1);
      expect(results[0].isBestMatch).toBe(true);
    });

    it('should match passenger boarding at an intermediate waypoint (Stop-Based Overlap)', async () => {
      const tripWithWaypoint = {
        ...publishedTrip,
        id: 'trip-overlap-waypoint',
        stops: [
          {
            sequenceOrder: 0,
            stopType: StopType.ORIGIN,
            stopName: 'Thủ Đức',
            stopAddress: 'Thủ Đức',
            latitude: 10.85,
            longitude: 106.75, // > 10km from passenger origin
            plannedArrivalTime: new Date(departureTime.getTime() - 1800000),
          },
          {
            sequenceOrder: 1,
            stopType: StopType.INTERMEDIATE_STOP,
            stopName: 'FPT HCM (Trạm đón)',
            stopAddress: 'FPT HCM',
            latitude: 10.7701,
            longitude: 106.6901, // Near passenger origin!
            plannedArrivalTime: departureTime,
          },
          {
            sequenceOrder: 2,
            stopType: StopType.DESTINATION,
            stopName: 'Bến Thành (Trạm trả)',
            stopAddress: 'Bến Thành',
            latitude: 10.7801,
            longitude: 106.7001, // Near passenger destination!
            plannedArrivalTime: new Date(departureTime.getTime() + 1800000),
          },
        ],
      };

      mockGetMany.mockResolvedValueOnce([tripWithWaypoint]);

      const results = await service.searchTrips({
        origin: passengerOrigin,
        destination: passengerDestination,
        departureTime,
        seatsNeeded: 1,
      });

      expect(results).toHaveLength(1);
      expect(results[0].nearestPickupLabel).toBe('FPT HCM (Trạm đón)');
      expect(results[0].nearestPickupDistanceKm).toBeLessThan(1);
      expect(results[0].isBestMatch).toBe(true);
    });

    it('should reject trip if passenger travels backwards against trip direction', async () => {
      const hanoiCoords = { latitude: 21.03, longitude: 105.85 };
      const bacNinhCoords = { latitude: 21.18, longitude: 106.07 }; // ~25km away from Hanoi

      const reversedTrip = {
        ...publishedTrip,
        id: 'trip-reversed',
        stops: [
          {
            sequenceOrder: 0,
            stopType: StopType.ORIGIN,
            stopName: 'Bắc Ninh (Xuất phát)',
            stopAddress: 'Bắc Ninh',
            latitude: bacNinhCoords.latitude,
            longitude: bacNinhCoords.longitude,
            plannedArrivalTime: departureTime,
          },
          {
            sequenceOrder: 1,
            stopType: StopType.DESTINATION,
            stopName: 'Hà Nội (Đích đến)',
            stopAddress: 'Hà Nội',
            latitude: hanoiCoords.latitude,
            longitude: hanoiCoords.longitude,
            plannedArrivalTime: new Date(departureTime.getTime() + 1800000),
          },
        ],
      };

      mockGetMany.mockResolvedValueOnce([reversedTrip]);

      const results = await service.searchTrips({
        origin: hanoiCoords,
        destination: bacNinhCoords,
        departureTime,
        seatsNeeded: 1,
      });

      // Passenger wants Hanoi -> Bac Ninh, but trip goes Bac Ninh (0) -> Hanoi (1)
      // Sequence order condition prevents reverse travel -> 0 matches!
      expect(results).toHaveLength(0);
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
        maxDropoffRadiusKm: 5,
      });

      expect(results).toHaveLength(0);
    });
  });
});

describe('lifecycle scheduling with BullMQ option validation', () => {
  it('enqueues both jobs using IDs accepted by the installed BullMQ', async () => {
    const { Job } = jest.requireActual('bullmq');
    const queue = {
      add: jest.fn(async (name, data, opts) => {
        const job = new Job(
          {
            qualifiedName: 'bull:test',
            toKey: (key: string) => key,
            opts: {},
            createBackend: () => ({}),
          },
          name,
          data,
          opts,
        );
        job.validateOptions({ data: JSON.stringify(data) });
        return job;
      }),
    };
    const service = new TripsService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any, queue as any);
    await (service as any).scheduleTripLifecycleJobs(
      { id: 'trip-123', departureTime: new Date(Date.now() + 3600000) },
      'driver',
    );
    expect(queue.add).toHaveBeenCalledTimes(2);
    expect(queue.add.mock.calls.map((call) => call[2].jobId)).toEqual([
      'reminder-trip-123',
      'no-show-trip-123',
    ]);
  });
});
