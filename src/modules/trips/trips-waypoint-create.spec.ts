import { TripPublicationService } from './services/publication/trip-publication.service';
import { TripScheduleService } from './services/publication/trip-schedule.service';
jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => {} }));
import { TripsService } from './services/trips.service';
import { Trip } from './entities/trip.entity';
import { TripStop } from './entities/trip-stop.entity';
import { resolveSettings } from '../settings/settings.registry';
const departureTime = new Date(Date.now() + 3600000);
const point = (n: number) => ({
  stopName: `Điểm ${n}`,
  stopAddress: `Đường ${n}`,
  latitude: 10 + n / 10,
  longitude: 106 + n / 10,
});
function setup() {
  const vehicle = {
    id: 'vehicle',
    driverProfileId: 'profile',
    driverProfile: { userId: 'driver' },
    seatCapacity: 4,
    isActive: true,
    verificationStatus: 'APPROVED',
  };
  const conflict = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(null),
  };
  const saved: { entity: Function; data: unknown }[] = [];
  const manager = {
    query: jest.fn(async (sql: string) => sql.includes('FROM conduct_decisions') ? [{ delta: 0 }] : []),
    findOne: jest.fn(async (entity) =>
      entity.name === 'DriverProfile'
        ? { id: 'profile', userId: 'driver', verificationStatus: 'APPROVED' }
        : vehicle,
    ),
    getRepository: jest.fn(() => ({ createQueryBuilder: () => conflict })),
    create: jest.fn((_, data) => data),
    save: jest.fn(async (entity, data) => {
      saved.push({ entity, data });
      return Array.isArray(data) ? data : { id: 'trip', ...data };
    }),
  };
  const db = {
    transaction: jest.fn(async (fn) => fn(manager)),
    getRepository: manager.getRepository,
  };
  const route = {
    distanceKm: 9.5,
    distanceMeters: 9500,
    durationSeconds: 3000,
    durationMinutes: 50,
    polyline: 'abc',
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
  const routing = {
    computeRoute: jest.fn().mockResolvedValue(route),
    computeTripRoute: jest.fn().mockResolvedValue(route),
  };
  const settings = {
    getAppSettings: jest.fn().mockResolvedValue(resolveSettings([])),
  };
  const publication = new TripPublicationService(
    { findVehicleById: jest.fn().mockResolvedValue(vehicle) } as never,
    routing as never,
    settings as never,
    {resolve:jest.fn().mockResolvedValue({route}),line:jest.fn(()=>({type:"LineString",coordinates:[[106,10],[107,11]]}))} as never,
    {validateWaypoints:jest.fn().mockResolvedValue(undefined)} as never,
    new TripScheduleService(),
  );
  const service = new TripsService(db as never, publication, new TripScheduleService());
  const input = {
    vehicleId: 'vehicle',
    baselineRouteId: 'id',
    departureTime,
    totalSeatsOffered: 2,
    costPerKm: 1200,
    origin: point(0),
    destination: point(2),
    waypoints: [
      {
        ...point(1),
        plannedDepartureTime: new Date(departureTime.getTime() + 35 * 60000),
      },
    ],
  };
  return { service, input, saved, manager, db, routing, settings, conflict };
}
it('persists real waypoint arrival, selected departure, final duration and policy snapshot', async () => {
  const { service, input, saved, manager } = setup();
  const trip = await service.createTrip('driver', input);
  expect(trip.estimatedArrivalTime.getTime()).toBe(departureTime.getTime() + 65 * 60000);
  expect(trip.totalDurationMinutes).toBe(65);
  expect(trip.maxStopWaitMinutesSnapshot).toBe(30);
  const stops = saved.find((s) => s.entity === TripStop)!.data as TripStop[];
  expect(stops[1].plannedArrivalTime.getTime()).toBe(departureTime.getTime() + 20 * 60000);
  expect(stops[1].plannedDepartureTime).toEqual(input.waypoints[0].plannedDepartureTime);
  expect(
    saved.some((s) => s.entity.name === 'TripRouteLeg' && (s.data as unknown[]).length === 2),
  ).toBe(true);
  expect(manager.findOne).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
  );
});
it('rejects invalid departures and current policy before opening transaction', async () => {
  const { service, input, db } = setup();
  input.waypoints[0].plannedDepartureTime = new Date(departureTime.getTime() + 51 * 60000);
  await expect(service.createTrip('driver', input)).rejects.toThrow();
  expect(db.transaction).not.toHaveBeenCalled();
});
it('validates conflict inside the transaction using end time including rest', async () => {
  const { service, input, conflict, manager } = setup();
  conflict.getOne.mockResolvedValue({ id: 'other' });
  await expect(service.createTrip('driver', input)).rejects.toThrow();
  expect(manager.findOne).toHaveBeenCalled();
  expect(manager.save).not.toHaveBeenCalled();
  expect(conflict.andWhere).toHaveBeenCalledWith(
    'trip.departureTime <= :windowEnd',
    expect.objectContaining({
      windowEnd: new Date(departureTime.getTime() + 95 * 60000),
    }),
  );
});
it('does not persist or notify when leg writes fail', async () => {
  const { service, input, manager } = setup();
  manager.save.mockImplementation(async (entity, data) => {
    if (entity.name === 'TripRouteLeg') throw new Error('write failed');
    return { id: 'trip', ...data };
  });
  await expect(service.createTrip('driver', input)).rejects.toThrow('Không thể lưu chuyến');
});
it('uses one settings snapshot and rejects out-of-range prices', async () => {
  const { service, input, settings } = setup();
  input.costPerKm = 700;
  await expect(service.createTrip('driver', input)).rejects.toThrow();
  expect(settings.getAppSettings).toHaveBeenCalledTimes(1);
});

it('rechecks departure lead time after routing and acquiring locks', async () => {
  const { service, input, manager } = setup();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(departureTime.getTime() - 3600000);
  const findOne = manager.findOne.getMockImplementation()!;
  manager.findOne.mockImplementation(async (entity) => {
    const row = await findOne(entity);
    clock.mockReturnValue(departureTime.getTime() - 5 * 60000);
    return row;
  });
  try {
    await expect(service.createTrip('driver', input)).rejects.toThrow('khởi hành');
    expect(manager.save).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
  }
});
it('rejects a suspension applied while routing was in flight', async () => {
  const { service, input, manager } = setup();
  const findOne = manager.findOne.getMockImplementation()!;
  manager.findOne.mockImplementation(async (entity) =>
    entity.name === 'DriverProfile'
      ? {
          id: 'profile',
          userId: 'driver',
          verificationStatus: 'APPROVED',
          suspendedUntil: new Date(Date.now() + 86400000),
        }
      : findOne(entity),
  );
  await expect(service.createTrip('driver', input)).rejects.toThrow('tạm khóa quyền tạo chuyến');
  expect(manager.save).not.toHaveBeenCalled();
});

it('rejects unconfirmed waypoint draft before transaction and directions', async () => {
 const {service,input,db,routing}=setup();
 delete (input as any).baselineRouteId;
 await expect(service.createTrip('driver',input)).rejects.toThrow('xác nhận');
 expect(db.transaction).not.toHaveBeenCalled();
 expect(routing.computeTripRoute).not.toHaveBeenCalled();
});
