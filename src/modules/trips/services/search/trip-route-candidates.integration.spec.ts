import { AddEndpointsOnlyPolicy1798675200000 } from '../../../../core/database/migrations/1798675200000-AddEndpointsOnlyPolicy';
import { AddBookingPointModes1795161639000 } from '../../../../core/database/migrations/1795161639000-AddBookingPointModes';
import { SeedRouteMatching1795161643000 } from '../../../../core/database/migrations/1795161643000-SeedRouteMatching';
import { resolveSettings } from '../../../settings/settings.registry';
import { DataSource } from 'typeorm';
import { CreateBookingFoundation1792454400000 } from '../../../../core/database/migrations/1792454400000-CreateBookingFoundation';
import { TripRouteCandidatesService } from './trip-route-candidates.service';
import { attachSearchFares } from './trip-search-fares';
import { estimateBookingFare } from '../../../bookings/engines/estimated-fare.engine';
import { projectSavedPositions } from './trip-route-position-query';

const url = process.env.BOOKING_TEST_DATABASE_URL;
const local = url && ['127.0.0.1','localhost'].includes(new URL(url).hostname) && new URL(url).pathname === '/routes_check';
const describeLocal = local ? describe : describe.skip;

describeLocal('booking foundation on disposable local PostGIS', () => {
  let db: DataSource;
  const schema = `booking_check_${Date.now()}`;
  const tripId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';
  const vehicleId = '33333333-3333-4333-8333-333333333333';
  const routeId = '44444444-4444-4444-8444-444444444444';
  const fromId = '55555555-5555-4555-8555-555555555555';
  const toId = '66666666-6666-4666-8666-666666666666';

  beforeAll(async () => {
    db = new DataSource({ type: 'postgres', url, extra: { max: 1 } });
    await db.initialize();
    await db.query(`CREATE SCHEMA ${schema}`);
    await db.query(`SET search_path TO ${schema}, public`);
    await db.query(`CREATE TABLE users(id uuid PRIMARY KEY); CREATE TABLE vehicles(id uuid PRIMARY KEY,vehicle_type text);
      CREATE TABLE trips(id uuid PRIMARY KEY,vehicle_id uuid,status text,departure_time timestamptz,estimated_arrival_time timestamptz,total_seats_offered int,driver_id uuid);
      CREATE TABLE trip_stops(id uuid PRIMARY KEY,trip_id uuid,sequence_order int,planned_departure_time timestamptz,planned_arrival_time timestamptz,stop_name text,stop_address text,latitude double precision,longitude double precision);
      CREATE TABLE trip_route_legs(id uuid PRIMARY KEY,trip_id uuid,sequence_order int,distance_meters int,duration_seconds int,geometry geometry(LineString,4326));
      CREATE TABLE trip_pricing(trip_id uuid,base_cost_per_km numeric(10,2));
      CREATE TABLE driver_passenger_preferences(driver_id uuid,passenger_id uuid,discount_percent integer,is_active boolean);`);
    await db.query(`INSERT INTO users VALUES ($1)`, [userId]);
    await db.query(`INSERT INTO vehicles VALUES ($1,'CAR_4_SEATS')`, [vehicleId]);
    await db.query(`INSERT INTO trips VALUES ($1,$2,'PUBLISHED',now()+interval '1 hour',now()+interval '5 hours',3)`, [tripId,vehicleId]);
    await db.query(`INSERT INTO trip_stops(id,trip_id,sequence_order,planned_departure_time) VALUES ($1,$3,0,now()+interval '1 hour'),($2,$3,1,now()+interval '5 hours')`, [fromId,toId,tripId]);
    await db.query(`INSERT INTO trip_route_legs VALUES ($1,$2,0,400000,14400,ST_GeomFromText('LINESTRING(0 0,1 1,0 1,1 0)',4326))`, [routeId,tripId]);
    await db.query(`INSERT INTO trip_pricing VALUES ($1,1200)`, [tripId]);
    const runner = db.createQueryRunner();
    await runner.connect();
    try {
      await new CreateBookingFoundation1792454400000().up(runner);
      await new AddBookingPointModes1795161639000().up(runner);
      await new AddEndpointsOnlyPolicy1798675200000().up(runner);
    }
    finally { await runner.release(); }
  });

  it('seeds only four search settings and preserves admin edits on retry', async () => {
      const runner = db.createQueryRunner();
      let policy;
      try {
        await runner.query('CREATE TABLE system_settings(setting_key text PRIMARY KEY, setting_value text NOT NULL)');
        const seed = new SeedRouteMatching1795161643000();
        await seed.up(runner);
        await runner.query("UPDATE system_settings SET setting_value='7' WHERE setting_key='trip.search_trip_limit'");
        await seed.up(runner);
        const rows = await runner.query('SELECT setting_key AS "settingKey", setting_value AS "settingValue" FROM system_settings');
        expect(rows).toHaveLength(4);
        policy = resolveSettings(rows);
      } finally {
        await runner.release();
      }
      expect(policy.searchTripLimit).toBe(7);
  });

  it('filters both car sizes, motorcycles and offered seats before projection', async () => {
    const service = new TripRouteCandidatesService(db);
    const search = (vehicleTypes: string[], seatsNeeded=1) => service.findCandidates({
      origin: {longitude:.5,latitude:.5},destination:{longitude:.9,latitude:.1},
      departureTime:new Date(Date.now()+2*3600000), vehicleTypes,seatsNeeded,
    } as any,1000,1000,new Date(),new Date(Date.now()+6*3600000),0,undefined,undefined,500);
    const cars=['CAR_4_SEATS','CAR_7_SEATS'];
    try {
      for(const type of [...cars,'MOTORBIKE']){
        await db.query('UPDATE vehicles SET vehicle_type=$1 WHERE id=$2',[type,vehicleId]);
        expect((await search(cars)).length>0).toBe(type!=='MOTORBIKE');
        expect((await search(['MOTORBIKE'])).length>0).toBe(type==='MOTORBIKE');
        expect(await search([type],4)).toHaveLength(0);
      }
    }finally{
      await db.query("UPDATE vehicles SET vehicle_type='CAR_4_SEATS' WHERE id=$1",[vehicleId]);
    }
  });

  it('keeps nearby projections on both sides that preview can resolve again', async () => {
    const [original] = await db.query('SELECT ST_AsText(geometry) AS line FROM trip_route_legs WHERE id=$1',[routeId]);
    try {
      await db.query("UPDATE trip_route_legs SET geometry=ST_GeomFromText('LINESTRING(0 0,0.002 0,0.005 0,0.008 0,0.012 0)',4326) WHERE id=$1",[routeId]);
      const origin={longitude:0.0035,latitude:0.001};
      const destination={longitude:0.011,latitude:0};
      const service=new TripRouteCandidatesService(db);
      const pairs=await service.findForTripCandidates(tripId,origin,destination,250);
      expect(pairs.map(p=>p.pickup.longitude).sort()).toEqual([0.002,0.0035,0.005]);
      for(const {pickup} of pairs){
        const saved=await projectSavedPositions(db.manager,tripId,[{...origin,key:'pickup',legId:pickup.tripLegId,hint:pickup.fraction}],250);
        expect(saved.get('pickup')).toMatchObject({fraction:pickup.fraction,plannedAt:pickup.plannedAt,longitude:pickup.longitude});
      }
      expect(await service.findForTripCandidates(tripId,origin,destination,130)).toHaveLength(1);
    } finally {
      await db.query('UPDATE trip_route_legs SET geometry=ST_GeomFromText($1,4326) WHERE id=$2',[original.line,routeId]);
    }
  });

  it('projects a map edit beyond the initial search radius while measuring access from the original address', async () => {
    const [{id}] = await db.query('SELECT id FROM trip_legs WHERE trip_id=$1', [tripId]);
    const points = await projectSavedPositions(db.manager, tripId, [{
      key: 'pickup', legId:id, hint:'0.010000000', latitude:0, longitude:0,
      selected:{latitude:0.75, longitude:0.25},
    }], 50);
    expect(points.get('pickup')).toMatchObject({latitude:0.75,longitude:0.25});
    expect(points.get('pickup')!.distanceMeters).toBeGreaterThan(5000);
  });

  it.each(['PUBLISHED_STOPS_V1', 'ENDPOINTS_ONLY_V1'])('matches ordered boundaries and scheduled times for %s', async (mode) => {
    await db.query("UPDATE trips SET booking_point_policy=$2 WHERE id=$1", [tripId,mode]);
    await db.query(`UPDATE trip_stops SET latitude=0,
      longitude=CASE WHEN id=$1 THEN 0 ELSE 1 END,
      allows_pickup=(id=$1),allows_dropoff=(id=$2),
      planned_arrival_time=planned_departure_time-interval '10 minutes'
      WHERE trip_id=$3`, [fromId,toId,tripId]);
    try {
      const service = new TripRouteCandidatesService(db);
      const pickup = {latitude: 0, longitude: 0};
      const dropoff = {latitude: 0, longitude: 1};
      const pair = await service.findForTrip(tripId, pickup, dropoff, 50);
      const [times] = await db.query(`SELECT a.planned_departure_time AS pickup,z.planned_arrival_time AS dropoff
        FROM trip_stops a CROSS JOIN trip_stops z WHERE a.id=$1 AND z.id=$2`, [fromId,toId]);
      expect(pair).toMatchObject({
        pickup: {fraction: '0.000000000', plannedAt: times.pickup},
        dropoff: {fraction: '1.000000000', plannedAt: times.dropoff},
      });
      expect(await service.findForTrip(tripId, {latitude: 0.5, longitude: 0.5}, dropoff, 50)).toBeNull();
      expect(await service.findForTrip(tripId, dropoff, pickup, 50)).toBeNull();
    } finally {
      await db.query('UPDATE trips SET booking_point_policy=NULL WHERE id=$1', [tripId]);
    }
  });

  it('prices a partial route for two seats at the saved 25% rate, matching the booking calculator', async () => {
    const [{ id }] = await db.query('SELECT id FROM trip_legs WHERE trip_id=$1', [tripId]);
    await db.query(`UPDATE trip_route_legs SET geometry=ST_GeomFromText('LINESTRING(0 0,0.01 0)',4326) WHERE id=$1`, [routeId]);
    await db.query('UPDATE trip_legs SET distance_meters=20000,cost_per_km=1000 WHERE id=$1', [id]);
    try {
      const interval = { tripLegId: id, startFraction: '0.25', endFraction: '0.75' };
      const match = { trip: { id: tripId, platformFeePercentSnapshot: '25.00' } };
      await attachSearchFares(db, [match as never], new Map([[tripId, [interval]]]), 2, 30, userId);
      const base = await estimateBookingFare(db.manager, [{ ...interval, distanceMeters: 20000, costPerKm: '1000.00' }], [], 2);
      expect(base).toBe('10000.00');
      expect(match).toMatchObject({ estimatedTotalAmount: '12500.00', estimatedFareDetails: {
        baseAmount: base, platformFee: '2500.00', platformFeePercent: '25.00', costPerKm: '1000.00',
      } });
      expect((match as { estimatedFareDetails?: { distanceMeters: number } }).estimatedFareDetails?.distanceMeters).toBeCloseTo(10000);
    } finally {
      await db.query(`UPDATE trip_route_legs SET geometry=ST_GeomFromText('LINESTRING(0 0,1 1,0 1,1 0)',4326) WHERE id=$1`, [routeId]);
      await db.query('UPDATE trip_legs SET distance_meters=400000,cost_per_km=1200 WHERE id=$1', [id]);
    }
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA ${schema} CASCADE`);
      await db.destroy();
    }
  });

  it('backfills one fixed leg and rejects an empty booking interval', async () => {
    const legs = await db.query(`SELECT * FROM trip_legs WHERE trip_id=$1`, [tripId]);
    expect(legs).toHaveLength(1);
    expect(legs[0].route_leg_id).toBe(routeId);
    const bookingId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    await db.query(`INSERT INTO bookings(id,booking_code,trip_id,passenger_id,pickup_trip_leg_id,pickup_fraction,pickup_location,pickup_label,planned_pickup_time,
      dropoff_trip_leg_id,dropoff_fraction,dropoff_location,dropoff_label,planned_dropoff_time,seats_booked)
      VALUES ($1,'CHECK-1',$2,$3,$4,0,ST_SetSRID(ST_Point(0,0),4326),'A',now()+interval '2 hours',
      $4,1,ST_SetSRID(ST_Point(1,0),4326),'D',now()+interval '3 hours',1)`, [bookingId,tripId,userId,legs[0].id]);
    await expect(db.query(`INSERT INTO booking_segments(booking_id,trip_id,trip_leg_id,start_fraction,end_fraction,seats_booked)
      VALUES ($1,$2,$3,0.5,0.5,1)`, [bookingId,tripId,legs[0].id])).rejects.toMatchObject({ code: '23514' });
    await expect(db.query(`INSERT INTO trip_route_legs VALUES (gen_random_uuid(),$1,2,1000,60,ST_GeomFromText('LINESTRING(0 0,0 0)',4326))`, [tripId]))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('retains both passages through a crossing on one route leg', async () => {
    const service = new TripRouteCandidatesService(db);
    const pairs = await service.findCandidates({ origin: { longitude: .5, latitude: .5 }, destination: { longitude: .9, latitude: .1 } } as any,
      1000,1000,new Date(Date.now()),new Date(Date.now()+6*3600000));
    expect(new Set(pairs.map(pair => pair.pickup.fraction)).size).toBeGreaterThanOrEqual(2);
    expect(pairs.every(pair => pair.pickup.plannedAt < pair.dropoff.plannedAt)).toBe(true);
  });

  it('retains separate nearby passages even when their distances differ', async () => {
    await db.query(`UPDATE trip_route_legs SET geometry=ST_GeomFromText('LINESTRING(0 0,1 1,0 1,1 0.01)',4326) WHERE id=$1`, [routeId]);
    try {
      const pairs = await new TripRouteCandidatesService(db).findCandidates({ origin: { longitude: .5, latitude: .5 }, destination: { longitude: .9, latitude: .109 } } as any,
        1000,2000,new Date(Date.now()),new Date(Date.now()+6*3600000));
      expect(new Set(pairs.filter(pair => pair.tripId === tripId).map(pair => pair.pickup.fraction)).size).toBe(2);
      for (const pair of pairs) {
        const saved = await projectSavedPositions(db.manager, tripId, [
          { key: 'pickup', legId: pair.pickup.tripLegId, hint: pair.pickup.fraction, longitude: .5, latitude: .5 },
          { key: 'dropoff', legId: pair.dropoff.tripLegId, hint: pair.dropoff.fraction, longitude: .9, latitude: .109 },
        ], 2000);
        expect(saved.get('pickup')).toMatchObject({ fraction: pair.pickup.fraction, plannedAt: pair.pickup.plannedAt });
        expect(saved.get('dropoff')).toMatchObject({ fraction: pair.dropoff.fraction, plannedAt: pair.dropoff.plannedAt });
      }
    } finally {
      await db.query(`UPDATE trip_route_legs SET geometry=ST_GeomFromText('LINESTRING(0 0,1 1,0 1,1 0)',4326) WHERE id=$1`, [routeId]);
    }
  });

  it('rejects reverse matches across nearby eastbound passages but allows a real westbound passage', async () => {
    const search = (from: number, to: number) => new TripRouteCandidatesService(db).findCandidates({
      origin: { longitude: from, latitude: 10.01 }, destination: { longitude: to, latitude: 10.01 },
    } as any, 5000, 5000, new Date(), new Date(Date.now() + 6 * 3600000));
    try {
      await db.query(`UPDATE trip_route_legs SET geometry=ST_GeomFromText('LINESTRING(106 10,106.2 10,106.2 10.1,106 10.1,106 10.02,106.2 10.02)',4326) WHERE id=$1`, [routeId]);
      expect((await search(106.09, 106.11)).some(pair => pair.tripId === tripId)).toBe(true);
      expect((await search(106.11, 106.09)).some(pair => pair.tripId === tripId)).toBe(false);
      await db.query(`UPDATE trip_route_legs SET geometry=ST_GeomFromText('LINESTRING(106 10,106.2 10,106.2 10.02,106 10.02)',4326) WHERE id=$1`, [routeId]);
      expect((await search(106.11, 106.09)).some(pair => pair.tripId === tripId)).toBe(true);
    } finally {
      await db.query(`UPDATE trip_route_legs SET geometry=ST_GeomFromText('LINESTRING(0 0,1 1,0 1,1 0)',4326) WHERE id=$1`, [routeId]);
    }
  });

  it('hides the owner and the passenger with an active booking, but not other viewers', async () => {
    const owner = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const stranger = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    const passenger = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
    const service = new TripRouteCandidatesService(db);
    const search = async (passengerId?: string) => (await service.findCandidates({
      origin: { longitude: .5, latitude: .5 }, destination: { longitude: .9, latitude: .1 },
    } as any, 1000, 1000, new Date(), new Date(Date.now() + 6 * 3600000), 0, undefined, passengerId))
      .some(pair => pair.tripId === tripId);
    const [leg] = await db.query('SELECT id FROM trip_legs WHERE trip_id=$1', [tripId]);
    const bookingId = 'abababab-abab-4bab-8bab-abababababab';
    try {
      await db.query('UPDATE trips SET driver_id=$1 WHERE id=$2', [owner, tripId]);
      await db.query('INSERT INTO users VALUES ($1)', [passenger]);
      expect(await search(owner)).toBe(false);
      expect(await search(stranger)).toBe(true);
      await db.query(`INSERT INTO bookings(id,booking_code,trip_id,passenger_id,pickup_trip_leg_id,pickup_fraction,pickup_location,pickup_label,planned_pickup_time,
        dropoff_trip_leg_id,dropoff_fraction,dropoff_location,dropoff_label,planned_dropoff_time,seats_booked,status)
        VALUES ($1,'CHECK-SEARCH',$2,$3,$4,0,ST_SetSRID(ST_Point(0,0),4326),'A',now()+interval '2 hours',
        $4,1,ST_SetSRID(ST_Point(1,0),4326),'D',now()+interval '3 hours',1,'CONFIRMED')`, [bookingId,tripId,passenger,leg.id]);
      expect(await search(passenger)).toBe(false);
      expect(await search(stranger)).toBe(true);
      expect(await search()).toBe(true);
      await db.query(`UPDATE bookings SET status='PENDING' WHERE id=$1`, [bookingId]);
      expect(await search(passenger)).toBe(false);
      await db.query(`UPDATE bookings SET planned_pickup_time=now()-interval '1 minute' WHERE id=$1`, [bookingId]);
      expect(await search(passenger)).toBe(true);
      await db.query(`UPDATE bookings SET status='CANCELLED' WHERE id=$1`, [bookingId]);
      expect(await search(passenger)).toBe(true);
    } finally {
      await db.query('DELETE FROM bookings WHERE id=$1', [bookingId]);
      await db.query('DELETE FROM users WHERE id=$1', [passenger]);
      await db.query('UPDATE trips SET driver_id=NULL WHERE id=$1', [tripId]);
    }
  });

  it('uses the saved departure after a driver rest for points on the outgoing leg', async () => {
    const restTrip = '77777777-7777-4777-8777-777777777777';
    const middle = '88888888-8888-4888-8888-888888888888';
    const firstRoute = '99999999-9999-4999-8999-999999999999';
    const secondRoute = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const firstStop = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const lastStop = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    await db.query(`INSERT INTO trips VALUES ($1,$2,'PUBLISHED',now()+interval '1 hour',now()+interval '3.5 hours',3)`, [restTrip,vehicleId]);
    await db.query(`INSERT INTO trip_stops(id,trip_id,sequence_order,planned_departure_time) VALUES ($1,$4,0,now()+interval '1 hour'),($2,$4,1,now()+interval '2.5 hours'),($3,$4,2,now()+interval '3.5 hours')`, [firstStop,middle,lastStop,restTrip]);
    await db.query(`INSERT INTO trip_route_legs VALUES ($1,$3,0,10000,3600,ST_GeomFromText('LINESTRING(106 10,106.1 10)',4326)),($2,$3,1,10000,3600,ST_GeomFromText('LINESTRING(106.1 10,106.2 10)',4326))`, [firstRoute,secondRoute,restTrip]);
    await db.query(`INSERT INTO trip_legs(trip_id,route_leg_id,from_stop_id,to_stop_id,sequence_order,distance_meters,cost_per_km,segment_cost)
      VALUES ($1,$2,$4,$5,0,10000,1200,12000),($1,$3,$5,$6,1,10000,1200,12000)`, [restTrip,firstRoute,secondRoute,firstStop,middle,lastStop]);
    const [rest] = await db.query(`SELECT planned_departure_time FROM trip_stops WHERE id=$1 AND trip_id=$2`, [middle,restTrip]);
    const service = new TripRouteCandidatesService(db);
    const pairs = await service.findCandidates({ origin: { longitude: 106.15, latitude: 10 }, destination: { longitude: 106.19, latitude: 10 } } as any,
      1000,1000,new Date(Date.now()),new Date(Date.now()+6*3600000));
    const pair = pairs.find(candidate => candidate.tripId === restTrip);
    expect(pair).toBeDefined();
    expect(pair!.pickup.plannedAt.getTime()).toBeGreaterThan(new Date(rest.planned_departure_time).getTime());
    expect(pair!.pickup.sequenceOrder).toBe(1);
    const boundary = await service.findCandidates({ origin: { longitude: 106.1, latitude: 10 }, destination: { longitude: 106.19, latitude: 10 } } as any,
      100,1000,new Date(Date.now()),new Date(Date.now()+6*3600000));
    const atRest = boundary.filter(candidate => candidate.tripId === restTrip);
    expect(atRest).toHaveLength(1);
    expect(atRest[0].pickup.sequenceOrder).toBe(1);
    expect(atRest[0].pickup.plannedAt.getTime()).toBe(new Date(rest.planned_departure_time).getTime());
    const beforeRest = await service.findCandidates({ origin: { longitude: 106.01, latitude: 10 }, destination: { longitude: 106.1, latitude: 10 } } as any,
      1000,100,new Date(Date.now()),new Date(Date.now()+6*3600000));
    const leaving = beforeRest.filter(candidate => candidate.tripId === restTrip);
    expect(leaving).toHaveLength(1);
    expect(leaving[0].dropoff.sequenceOrder).toBe(0);
    expect(leaving[0].dropoff.plannedAt.getTime()).toBe(new Date(rest.planned_departure_time).getTime()-30*60000);
  });

  it('excludes reverse travel and a legacy trip without complete booking legs', async () => {
    const service = new TripRouteCandidatesService(db);
    const reverse = await service.findCandidates({ origin: { longitude: 106.19, latitude: 10 }, destination: { longitude: 106.01, latitude: 10 } } as any,
      1000,1000,new Date(Date.now()),new Date(Date.now()+6*3600000));
    expect(reverse).toHaveLength(0);
    const legacy = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const route = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    await db.query(`INSERT INTO trips VALUES ($1,$2,'PUBLISHED',now()+interval '1 hour',now()+interval '2 hours',3)`, [legacy,vehicleId]);
    await db.query(`INSERT INTO trip_route_legs VALUES ($1,$2,0,10000,3600,ST_GeomFromText('LINESTRING(106 10,106.1 10)',4326))`, [route,legacy]);
    const found = await service.findCandidates({ origin: { longitude: 106.01, latitude: 10 }, destination: { longitude: 106.09, latitude: 10 } } as any,
      1000,1000,new Date(Date.now()),new Date(Date.now()+6*3600000));
    expect(found.some(pair => pair.tripId === legacy)).toBe(false);
  });

  (process.env.MATCH_SQL_BENCH === '1' ? it : it.skip)('profiles candidate SQL across local fixture sizes', async () => {
    const service = new TripRouteCandidatesService(db);
    const now = Date.now();
    const search = () => service.findCandidates({
      origin: {longitude:105.01,latitude:10},destination:{longitude:105.09,latitude:10},
      departureTime:new Date(now+2*3600000), seatsNeeded:1,
    } as any,1000,1000,new Date(now),new Date(now+6*3600000),0,undefined,undefined,500);
    const [version]=await db.query('SELECT version(),postgis_lib_version()');
    console.log(JSON.stringify(version));
    for(const size of [100,1000,10000]){
      await db.query('BEGIN');
      try {
        await db.query(`CREATE TEMP TABLE samples ON COMMIT DROP AS SELECT n,gen_random_uuid() t,gen_random_uuid() a,gen_random_uuid() b,gen_random_uuid() r FROM generate_series(1,${size}) n;
          INSERT INTO trips(id,vehicle_id,status,departure_time,estimated_arrival_time,total_seats_offered)
            SELECT t,'${vehicleId}','PUBLISHED',now()+interval '1 hour',now()+interval '2 hours',3 FROM samples;
          INSERT INTO trip_stops(id,trip_id,sequence_order,planned_departure_time)
            SELECT a,t,0,now()+interval '1 hour' FROM samples UNION ALL SELECT b,t,1,now()+interval '2 hours' FROM samples;
          INSERT INTO trip_route_legs SELECT r,t,0,11000,3600,
            ST_Translate(ST_GeomFromText('LINESTRING(105 10,105.1 10)',4326),0,CASE WHEN n%100=0 THEN 0 ELSE 1 END) FROM samples;
          INSERT INTO trip_legs(trip_id,route_leg_id,from_stop_id,to_stop_id,sequence_order,distance_meters,cost_per_km,segment_cost)
            SELECT t,r,a,b,0,11000,1200,13200 FROM samples;
          ANALYZE trips; ANALYZE trip_stops; ANALYZE trip_legs; ANALYZE trip_route_legs;`);
        const spy=jest.spyOn(db,'query');
        try{
          for(let i=0;i<3;i++)await search();
          const [sql,params]=spy.mock.calls[0];
          const times:number[]=[];
          for(let i=0;i<20;i++){
            const start=performance.now();
            const rows=await search();
            times.push(performance.now()-start);
            expect(new Set(rows.map(r=>r.tripId)).size).toBe(size/100);
          }
          times.sort((a,b)=>a-b);
          const plan=await db.query('EXPLAIN (ANALYZE, BUFFERS) '+sql,params);
          console.log(JSON.stringify({size,p50:times[9],p95:times[18],plan}));
        }finally{spy.mockRestore()}
      }finally{await db.query('ROLLBACK')}
    }
  },180000);
});
