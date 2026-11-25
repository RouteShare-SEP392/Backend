import { TripPublicationService } from './publication/trip-publication.service';
import { TripScheduleService } from './publication/trip-schedule.service';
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
import { TripLeg } from '../entities/trip-leg.entity';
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
  let routingService: RoutingService;
  let mockGetMany: jest.Mock;
  let mockGetOne: jest.Mock;
  let mockAndWhere: jest.Mock;
  let savedStopsRecord: any[] = [];
  let savedTripLegsRecord: any[] = [];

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
    savedTripLegsRecord = [];
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {provide:TripBaselineService,useValue:{resolve:jest.fn(async()=>({})),line:jest.fn(()=>({type:"LineString",coordinates:[[106,10],[107,11]]}))}},
        {provide:RouteProximityService,useValue:{validateWaypoints:jest.fn(async()=>{})}},
        TripsService,
        TripPublicationService,
        TripScheduleService,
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
            query: jest.fn(async (sql: string) => sql.includes('FROM conduct_decisions') ? [{ delta: 0 }] : []),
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
                      if (entityClassOrData === TripLeg) savedTripLegsRecord = data;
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
    routingService = module.get<RoutingService>(RoutingService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('persists a fixed booking leg for each published route leg', async () => {
    mockVehicle.vehicleType = VehicleType.CAR_4_SEATS;
    await service.createTrip('driver-123', {
      vehicleId: 'vehicle-123', departureTime: new Date(Date.now() + 3600000),
      totalSeatsOffered: 2, origin: { stopName: 'A', stopAddress: 'A', latitude: 10, longitude: 106 },
      destination: { stopName: 'D', stopAddress: 'D', latitude: 11, longitude: 107 },
      costPerKm: 1200,
    } as any);
    expect(savedTripLegsRecord).toHaveLength(1);
    expect(savedTripLegsRecord[0]).toEqual(expect.objectContaining({ tripId: 'trip-123', sequenceOrder: 0, distanceMeters: 20000, costPerKm: '1200.00', segmentCost: '24000.00' }));
  });

  it('rejects a route leg whose geometry has no traveled length', async () => {
    mockVehicle.vehicleType = VehicleType.CAR_4_SEATS;
    jest.spyOn(routingService, 'computeTripRoute').mockResolvedValueOnce({
      distanceKm: 20, distanceMeters: 20000, durationSeconds: 1800, durationMinutes: 30,
      polyline: 'mock', points: [{ latitude: 10, longitude: 106 }, { latitude: 10, longitude: 106 }],
      legs: [{ sequenceOrder: 0, distanceMeters: 20000, durationSeconds: 1800,
        points: [{ latitude: 10, longitude: 106 }, { latitude: 10, longitude: 106 }] }],
    } as any);
    await expect(service.createTrip('driver-123', {
      vehicleId: 'vehicle-123', departureTime: new Date(Date.now() + 3600000), totalSeatsOffered: 2,
      origin: { stopName: 'A', stopAddress: 'A', latitude: 10, longitude: 106 },
      destination: { stopName: 'D', stopAddress: 'D', latitude: 10, longitude: 106 }, costPerKm: 1200,
    } as any)).rejects.toThrow('Dữ liệu chặng');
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
    expect(savedTripLegsRecord.map(leg => leg.sequenceOrder)).toEqual([0, 1, 2]);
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

});


describe("publication lifecycle dispatch", () => {
  it.each([false, true])(
    "dispatches only after commit; transaction failure=%s",
    async (failed) => {
      const events: string[] = [];
      const trip = { id: "published" };
      const publication = {
        prepare: jest.fn(async () => ({})),
        write: jest.fn(async () => trip),
      };
      const db = {
        transaction: async (fn: any) => {
          if (failed) throw new Error("database failure");
          const value = await fn({});
          events.push("committed");
          return value;
        },
      };
      const lifecycle = {
        scheduleTripLifecycleJobs: jest.fn(async () => {
          events.push("scheduled");
        }),
      };
      const service = new TripsService(
        db as any,
        publication as any,
        {} as any,
        lifecycle as any,
      );
      if (failed) {
        await expect(service.createTrip("driver", {} as any)).rejects.toThrow(
          "Không thể lưu chuyến đi",
        );
        expect(lifecycle.scheduleTripLifecycleJobs).not.toHaveBeenCalled();
      } else {
        await expect(service.createTrip("driver", {} as any)).resolves.toBe(
          trip,
        );
        expect(lifecycle.scheduleTripLifecycleJobs).toHaveBeenCalledWith(
          trip,
          "driver",
        );
        expect(events).toEqual(["committed", "scheduled"]);
      }
    },
  );
});
