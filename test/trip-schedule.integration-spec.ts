import { TripPublicationService } from '../src/modules/trips/services/publication/trip-publication.service';
import { TripScheduleService } from '../src/modules/trips/services/publication/trip-schedule.service';
import { AddWaypointDistanceSetting1791763200000 } from '../src/core/database/migrations/1791763200000-AddWaypointDistanceSetting';
jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => {} }));
import { DataSource } from 'typeorm';
import { join } from 'path';
import { User } from '../src/modules/users/entities/user.entity';
import { DriverProfile } from '../src/modules/drivers/entities/driver-profile.entity';
import { Vehicle } from '../src/modules/vehicles/entities/vehicle.entity';
import { Trip } from '../src/modules/trips/entities/trip.entity';
import { TripStop } from '../src/modules/trips/entities/trip-stop.entity';
import { TripRouteLeg } from '../src/modules/trips/entities/trip-route-leg.entity';
import { VerificationStatus } from '../src/common/enums/verification-status.enum';
import { TripsService } from '../src/modules/trips/services/trips.service';
import { SettingsService } from '../src/modules/settings/services/settings.service';
import { SystemSetting } from '../src/modules/settings/entities/system-setting.entity';
import { CreateSystemSettings1791676800000 } from '../src/core/database/migrations/1791676800000-CreateSystemSettings';
import { AddStopWaitSetting1791676801000 } from '../src/core/database/migrations/1791676801000-AddStopWaitSetting';
import { AddTripRouteLegsAndStopWaitSnapshot1791676802000 } from '../src/core/database/migrations/1791676802000-AddTripRouteLegsAndStopWaitSnapshot';
const schema = 'trip_schedule_test_1791676802';
const local = {
  type: 'postgres' as const,
  host: '127.0.0.1',
  port: 55439,
  username: 'postgres',
  password: 'routeshare-local-test',
  database: 'routeshare_test',
};
let bootstrap: DataSource,
  db: DataSource,
  driver: User,
  vehicle: Vehicle,
  service: TripsService,
  settings: SettingsService;
beforeAll(async () => {
  bootstrap = await new DataSource(local).initialize();
  await bootstrap.query(`CREATE SCHEMA "${schema}"`);
  db = await new DataSource({
    ...local,
    schema,
    extra: { options: `-c search_path=${schema},public` },
    entities: [join(process.cwd(), 'src/**/*.entity.ts').replace(/\\/g, '/')],
    synchronize: true,
  }).initialize();
  driver = await db.getRepository(User).save({
    phone: '0900000011',
    fullName: 'Tài xế test',
    passwordHash: 'test-only',
  });
  const profile = await db.getRepository(DriverProfile).save({
    userId: driver.id,
    verificationStatus: VerificationStatus.APPROVED,
  });
  vehicle = await db.getRepository(Vehicle).save({
    driverProfileId: profile.id,
    make: 'Test',
    model: 'Test',
    color: 'Trắng',
    plateNumber: 'TEST-001',
    seatCapacity: 4,
    verificationStatus: VerificationStatus.APPROVED,
    isActive: true,
  });
  // Establish old schema first, then exercise feature migration against it.
  await db.query('DROP TABLE trip_route_legs');
  await db.query('ALTER TABLE trips DROP COLUMN max_stop_wait_minutes_snapshot');
  const runner = db.createQueryRunner();
  await new AddTripRouteLegsAndStopWaitSnapshot1791676802000().up(runner);
  await db.query('DROP TABLE system_settings');
  await new CreateSystemSettings1791676800000().up(runner);
  await new AddStopWaitSetting1791676801000().up(runner);
  await runner.release();
  settings = new SettingsService(db.getRepository(SystemSetting), db);
  const point = (n: number) => ({
    latitude: 10 + n / 10,
    longitude: 106 + n / 10,
  });
  const route = {
    distanceKm: 9.5,
    distanceMeters: 9500,
    durationSeconds: 3000,
    durationMinutes: 50,
    polyline: 'encoded',
    points: [point(0), point(1), point(2)],
    legs: [
      {
        sequenceOrder: 0,
        distanceMeters: 3500,
        durationSeconds: 1200,
        points: [point(0), point(1)],
      },
      {
        sequenceOrder: 1,
        distanceMeters: 6000,
        durationSeconds: 1800,
        points: [point(1), point(2)],
      },
    ],
  };
  const publication = new TripPublicationService(
    {
      findVehicleById: async (id) =>
        db.getRepository(Vehicle).findOne({ where: { id }, relations: ['driverProfile'] }),
    } as never,
    { computeTripRoute: async () => route } as never,
    settings,
    {resolve:async()=>({route}),line:()=>({type:"LineString",coordinates:[[106,10],[107,11]]})} as never,
    {validateWaypoints:async()=>{}} as never,
    new TripScheduleService(),
  );
  service = new TripsService(db, publication, new TripScheduleService());
});
afterAll(async () => {
  if (db?.isInitialized) await db.destroy();
  if (bootstrap?.isInitialized) {
    await bootstrap.query(`DROP SCHEMA "${schema}" CASCADE`);
    await bootstrap.destroy();
  }
});
afterEach(() => jest.restoreAllMocks());
beforeEach(async () => {
  await db.query('DELETE FROM trip_route_legs');
  await db.query('DELETE FROM trips');
});
function input() {
  const departureTime = new Date(Date.now() + 3600000);
  const point = (n: number) => ({
    stopName: `Điểm ${n}`,
    stopAddress: `Đường ${n}`,
    latitude: 10 + n / 10,
    longitude: 106 + n / 10,
  });
  return {
    vehicleId: vehicle.id,
    departureTime,
    totalSeatsOffered: 2,
    costPerKm: 1200,
    origin: point(0),
    destination: point(2),
    baselineRouteId: "id",
    waypoints: [
      {
        ...point(1),
        plannedDepartureTime: new Date(departureTime.getTime() + 35 * 60000),
      },
    ],
  };
}
it('serializes simultaneous trip creation for one driver/vehicle', async () => {
  const request = input();
  const results = await Promise.allSettled([
    service.createTrip(driver.id, request),
    service.createTrip(driver.id, request),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await db.getRepository(Trip).count()).toBe(1);
  expect(await db.getRepository(TripStop).count()).toBe(3);
  expect(await db.getRepository(TripRouteLeg).count()).toBe(2);
  const trip = await db.getRepository(Trip).findOneByOrFail({ driverId: driver.id });
  expect(trip.maxStopWaitMinutesSnapshot).toBe(30);
  expect(trip.totalDurationMinutes).toBe(65);
});
it('rolls back the trip, stops and pricing when a leg cannot persist', async () => {
  const original = db.transaction.bind(db);
  jest.spyOn(db, 'transaction').mockImplementation(
    async (...args: unknown[]) =>
      original(async (manager) => {
        const save = manager.save.bind(manager);
        jest.spyOn(manager, 'save').mockImplementation(async (...params: unknown[]) => {
          if (params[0] === TripRouteLeg) throw new Error('forced leg failure');
          return (save as Function)(...params);
        });
        return (args.at(-1) as Function)(manager);
      }) as never,
  );
  await expect(service.createTrip(driver.id, input())).rejects.toThrow('Không thể lưu chuyến');
  expect(await db.getRepository(Trip).count()).toBe(0);
  expect(await db.getRepository(TripStop).count()).toBe(0);
  jest.restoreAllMocks();
});
it('protects concurrent admin updates with the advisory transaction lock', async () => {
  await Promise.all([
    settings.updateSettings(driver.id, { minCostPerKm: 900 }),
    settings.updateSettings(driver.id, { maxStopWaitMinutes: 45 }),
  ]);
  expect(await settings.getAppSettings()).toMatchObject({
    minCostPerKm: 900,
    maxStopWaitMinutes: 45,
  });
});
it('supports migration down/up without rewriting existing stop timestamps', async () => {
  const trip = await service.createTrip(driver.id, input());
  const stopsBefore = await db
    .getRepository(TripStop)
    .find({ where: { tripId: trip.id }, order: { sequenceOrder: 'ASC' } });
  const runner = db.createQueryRunner();
  const migration = new AddTripRouteLegsAndStopWaitSnapshot1791676802000();
  await migration.down(runner);
  await migration.up(runner);
  await runner.release();
  expect(
    (await db.getRepository(Trip).findOneByOrFail({ id: trip.id })).maxStopWaitMinutesSnapshot,
  ).toBeNull();
  expect(
    (
      await db
        .getRepository(TripStop)
        .find({ where: { tripId: trip.id }, order: { sequenceOrder: 'ASC' } })
    ).map((s) => s.plannedDepartureTime),
  ).toEqual(stopsBefore.map((s) => s.plannedDepartureTime));
});

it('seeds waypoint distance without overwriting admin configuration on up/down',async()=>{
 const runner=db.createQueryRunner(),migration=new AddWaypointDistanceSetting1791763200000();
 try{
  await migration.up(runner);
  const repo=db.getRepository(SystemSetting);
  expect((await repo.findOneByOrFail({settingKey:'trip.max_waypoint_distance_meters'})).settingValue).toBe('1000');
  await repo.update({settingKey:'trip.max_waypoint_distance_meters'},{settingValue:'1500'});
  await migration.up(runner);await migration.down();
  expect((await repo.findOneByOrFail({settingKey:'trip.max_waypoint_distance_meters'})).settingValue).toBe('1500');
 }finally{await runner.release();}
});
