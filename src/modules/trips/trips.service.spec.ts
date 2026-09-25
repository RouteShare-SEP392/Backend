import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TripsService } from './trips.service';
import { RoutingService } from '../../core/routing/routing.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { VerificationStatus } from '../../common/enums/verification-status.enum';

describe('TripsService', () => {
  let service: TripsService;
  let vehiclesService: VehiclesService;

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
          useValue: {
            transaction: jest.fn(async (cb) => {
              const mockEntityManager = {
                create: jest.fn((entityClass, data) => ({ ...data })),
                save: jest.fn((entityClassOrData, maybeData) => {
                  const data = maybeData ?? entityClassOrData;
                  if (Array.isArray(data)) {
                    return Promise.resolve(data.map((item, idx) => ({ id: `stop-${idx}`, ...item })));
                  }
                  return Promise.resolve({ id: 'trip-123', ...data });
                }),
              };
              return cb(mockEntityManager);
            }),
            getRepository: jest.fn(),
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
});
