import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import { AppModule } from '../src/app.module';
import { createGlobalValidationPipe } from '../src/common/pipes/validation.pipe';
import { AppGqlExceptionFilter } from '../src/common/filters/gql-exception.filter';
import { GeocodingService } from '../src/modules/maps/services/geocoding.service';
import { RoutingService } from '../src/modules/maps/services/routing.service';
import { TripsService } from '../src/modules/trips/services/trips.service';
import { User } from '../src/modules/users/entities/user.entity';
import { UserRole } from '../src/modules/users/enums/user-role.enum';
import { DriverProfile } from '../src/modules/drivers/entities/driver-profile.entity';
import { Vehicle } from '../src/modules/vehicles/entities/vehicle.entity';
import { VehicleType } from '../src/modules/vehicles/enums/vehicle-type.enum';
import { VerificationStatus } from '../src/common/enums/verification-status.enum';
import { LuggageCapacity } from '../src/modules/trips/enums/luggage-capacity.enum';
import { StopType } from '../src/modules/trips/enums/stop-type.enum';
import { TripStatus } from '../src/modules/trips/enums/trip-status.enum';

dotenv.config();

const shouldRunLiveDbTest =
  process.env.RUN_LIVE_DB_TESTS === 'true' ||
  (Boolean(process.env.DB_HOST) &&
    !['localhost', '127.0.0.1'].includes(process.env.DB_HOST!) &&
    process.env.CI !== 'true');

const testSuite = shouldRunLiveDbTest ? describe : describe.skip;

testSuite('Publish Trip Flow (End-to-End)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let geocodingService: GeocodingService;
  let routingService: RoutingService;
  let tripsService: TripsService;

  let testUser: User;
  let testDriverProfile: DriverProfile;
  let testVehicle: Vehicle;
  let createdTripId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(createGlobalValidationPipe());
    app.useGlobalFilters(new AppGqlExceptionFilter());
    await app.init();

    dataSource = moduleFixture.get<DataSource>(DataSource);
    geocodingService = moduleFixture.get<GeocodingService>(GeocodingService);
    routingService = moduleFixture.get<RoutingService>(RoutingService);
    tripsService = moduleFixture.get<TripsService>(TripsService);

    const userRepo = dataSource.getRepository(User);
    const driverRepo = dataSource.getRepository(DriverProfile);
    const vehicleRepo = dataSource.getRepository(Vehicle);

    const testPhone = `09${Math.floor(10000000 + Math.random() * 90000000)}`;
    const testEmail = `e2e_driver_${Date.now()}@routeshare.vn`;

    const newUser = userRepo.create();
    newUser.phone = testPhone;
    newUser.email = testEmail;
    newUser.fullName = 'Test Driver E2E';
    newUser.passwordHash = '$2b$10$e2eTestingHashedPasswordPlaceholder12345678';
    newUser.role = UserRole.USER;
    newUser.isPhoneVerified = true;
    newUser.isIdentityVerified = true;
    testUser = await userRepo.save(newUser);

    const newDriver = driverRepo.create();
    newDriver.userId = testUser.id;
    newDriver.verificationStatus = VerificationStatus.APPROVED;
    testDriverProfile = await driverRepo.save(newDriver);

    const newVehicle = vehicleRepo.create();
    newVehicle.driverProfileId = testDriverProfile.id;
    newVehicle.make = 'Honda';
    newVehicle.model = 'City';
    newVehicle.color = 'Trắng';
    newVehicle.plateNumber = `51F-${Math.floor(10000 + Math.random() * 90000)}`;
    newVehicle.vehicleType = VehicleType.CAR_4_SEATS;
    newVehicle.seatCapacity = 5;
    newVehicle.verificationStatus = VerificationStatus.APPROVED;
    newVehicle.isActive = true;
    testVehicle = await vehicleRepo.save(newVehicle);
  }, 60000);

  afterAll(async () => {
    try {
      if (dataSource?.isInitialized) {
        if (createdTripId) {
          await dataSource.query(`DELETE FROM trip_stops WHERE trip_id = $1`, [createdTripId]);
          await dataSource.query(`DELETE FROM trip_pricing WHERE trip_id = $1`, [createdTripId]);
          await dataSource.query(`DELETE FROM trips WHERE id = $1`, [createdTripId]);
        }
        if (testVehicle?.id) {
          await dataSource.query(`DELETE FROM vehicles WHERE id = $1`, [testVehicle.id]);
        }
        if (testDriverProfile?.id) {
          await dataSource.query(`DELETE FROM driver_profiles WHERE id = $1`, [testDriverProfile.id]);
        }
        if (testUser?.id) {
          await dataSource.query(`DELETE FROM users WHERE id = $1`, [testUser.id]);
        }
      }
    } catch (e) {
      console.warn('Cleanup error:', e);
    }

    if (app) {
      await app.close();
    }
  });

  it('Step 1: Geocoding - searchPlaces should return location predictions or territory fallback', async () => {
    const results = await geocodingService.searchPlaces('Hoàng Sa');
    expect(results).toBeDefined();
    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].label).toContain('Hoàng Sa');
  });

  it('Step 2: Routing - computeRoute should calculate distance, duration and polyline between 2 points', async () => {
    const origin = { latitude: 10.8142, longitude: 106.7118 };
    const destination = { latitude: 10.8411, longitude: 106.8099 };

    const route = await routingService.computeRoute(origin, destination);

    expect(route).toBeDefined();
    expect(route.distanceMeters).toBeGreaterThan(5000);
    expect(route.distanceKm).toBeGreaterThan(5);
    expect(route.durationSeconds).toBeGreaterThan(0);
    expect(route.polyline).toBeDefined();
    expect(typeof route.polyline).toBe('string');
  });

  it('Step 3: Publish Trip - createTrip should store Trip with PostGIS LineString, Stops, and Pricing', async () => {
    const departureTime = new Date(Date.now() + 2 * 3600000);

    const createTripInput = {
      vehicleId: testVehicle.id,
      departureTime,
      totalSeatsOffered: 3,
      luggageAllowed: LuggageCapacity.MEDIUM,
      isInstantBooking: true,
      driverNotes: 'Chuyến đi thử nghiệm E2E - Đón đúng giờ',
      costPerKm: 1500,
      origin: {
        stopName: 'Bến xe Miền Đông',
        stopAddress: '292 Đinh Bộ Lĩnh, Phường 26, Bình Thạnh, TP.HCM',
        latitude: 10.8142,
        longitude: 106.7118,
      },
      destination: {
        stopName: 'Đại học FPT TP.HCM',
        stopAddress: 'Đường D1, Khu Công Nghệ Cao, Long Thạnh Mỹ, TP. Thủ Đức, TP.HCM',
        latitude: 10.8411,
        longitude: 106.8099,
      },
    };

    const trip = await tripsService.createTrip(testUser.id, createTripInput as any);

    expect(trip).toBeDefined();
    expect(trip.id).toBeDefined();
    createdTripId = trip.id;

    expect(trip.driverId).toBe(testUser.id);
    expect(trip.vehicleId).toBe(testVehicle.id);
    expect(trip.status).toBe(TripStatus.PUBLISHED);
    expect(trip.totalSeatsOffered).toBe(3);
    expect(trip.availableSeats).toBe(3);
    expect(trip.totalDistanceKm).toBeGreaterThan(5);
    expect(trip.routeGeometry).toBeDefined();
    expect(trip.routeGeometry.type).toBe('LineString');
    expect(Array.isArray(trip.routeGeometry.coordinates)).toBe(true);
    expect(trip.routeGeometry.coordinates.length).toBeGreaterThan(1);

    const stops = await dataSource.query(
      `SELECT * FROM trip_stops WHERE trip_id = $1 ORDER BY sequence_order ASC`,
      [trip.id],
    );
    expect(stops.length).toBe(2);
    expect(stops[0].stop_type).toBe(StopType.ORIGIN);
    expect(stops[0].stop_name).toBe('Bến xe Miền Đông');
    expect(stops[1].stop_type).toBe(StopType.DESTINATION);
    expect(stops[1].stop_name).toBe('Đại học FPT TP.HCM');

    const stopGeomCheck = await dataSource.query(
      `SELECT ST_AsText(location) as wkt FROM trip_stops WHERE trip_id = $1 ORDER BY sequence_order ASC`,
      [trip.id],
    );
    expect(stopGeomCheck[0].wkt).toContain('POINT(106.7118 10.8142)');
    expect(stopGeomCheck[1].wkt).toContain('POINT(106.8099 10.8411)');

    const pricing = await dataSource.query(
      `SELECT * FROM trip_pricing WHERE trip_id = $1`,
      [trip.id],
    );
    expect(pricing.length).toBe(1);
    expect(Number(pricing[0].base_cost_per_km)).toBe(1500);
    expect(Number(pricing[0].total_estimated_fare)).toBeGreaterThan(0);
  });
});
