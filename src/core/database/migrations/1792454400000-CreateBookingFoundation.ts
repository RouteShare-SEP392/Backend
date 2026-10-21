import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBookingFoundation1792454400000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    const legacyBookings = await r.hasTable('bookings');
    const legacyTripLegs = await r.hasTable('trip_legs');
    if (legacyBookings !== legacyTripLegs)
      throw new Error('Schema booking cũ không đầy đủ; dừng migration để bảo toàn dữ liệu.');
    if (legacyTripLegs) {
      const [existing] = await r.query('SELECT EXISTS(SELECT 1 FROM trip_legs) AS has_rows');
      if (existing.has_rows)
        throw new Error('trip_legs cũ đã có dữ liệu; cần đối chiếu trước khi chuyển đổi.');
    }
    await r.query(`
      ALTER TABLE trip_route_legs ADD CONSTRAINT trip_route_legs_trip_id_id_unique UNIQUE (trip_id,id);
      ALTER TABLE trip_route_legs ADD CONSTRAINT trip_route_legs_nonempty_geometry CHECK (ST_NPoints(geometry)>=2 AND ST_Length(geometry)>0) NOT VALID;
      ALTER TABLE trip_stops ADD CONSTRAINT trip_stops_trip_id_id_unique UNIQUE (trip_id,id);
      CREATE INDEX trip_route_legs_geography_idx ON trip_route_legs USING GIST ((geometry::geography));
    `);
    if (legacyTripLegs) await r.query(`
      ALTER TABLE trip_legs ALTER COLUMN id SET DEFAULT gen_random_uuid();
      ALTER TABLE trip_legs ADD CONSTRAINT trip_legs_trip_id_id_unique UNIQUE (trip_id,id);
      ALTER TABLE trip_legs ADD CONSTRAINT trip_legs_sequence_nonnegative CHECK (sequence_order >= 0);
      ALTER TABLE trip_legs ADD CONSTRAINT trip_legs_distance_positive CHECK (distance_meters > 0);
      ALTER TABLE trip_legs ADD CONSTRAINT trip_legs_cost_nonnegative CHECK (cost_per_km >= 0 AND segment_cost >= 0);
      ALTER TABLE trip_legs ADD CONSTRAINT trip_legs_route_same_trip FOREIGN KEY (trip_id,route_leg_id) REFERENCES trip_route_legs(trip_id,id);
      ALTER TABLE trip_legs ADD CONSTRAINT trip_legs_from_stop_same_trip FOREIGN KEY (trip_id,from_stop_id) REFERENCES trip_stops(trip_id,id);
      ALTER TABLE trip_legs ADD CONSTRAINT trip_legs_to_stop_same_trip FOREIGN KEY (trip_id,to_stop_id) REFERENCES trip_stops(trip_id,id);
    `);
    else await r.query(`
      CREATE TABLE trip_legs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        route_leg_id uuid NOT NULL UNIQUE, from_stop_id uuid NOT NULL, to_stop_id uuid NOT NULL,
        sequence_order int NOT NULL CHECK (sequence_order >= 0), distance_meters int NOT NULL CHECK (distance_meters > 0),
        cost_per_km numeric(10,2) NOT NULL CHECK (cost_per_km >= 0), segment_cost numeric(12,2) NOT NULL CHECK (segment_cost >= 0),
        UNIQUE (trip_id,sequence_order), UNIQUE (trip_id,id),
        FOREIGN KEY (trip_id,route_leg_id) REFERENCES trip_route_legs(trip_id,id),
        FOREIGN KEY (trip_id,from_stop_id) REFERENCES trip_stops(trip_id,id),
        FOREIGN KEY (trip_id,to_stop_id) REFERENCES trip_stops(trip_id,id)
      );
    `);
    if (legacyBookings) await r.query(`
      ALTER TABLE bookings ADD COLUMN pickup_trip_leg_id uuid;
      ALTER TABLE bookings ADD COLUMN pickup_fraction numeric(12,9);
      ALTER TABLE bookings ADD COLUMN pickup_location geometry(Point,4326);
      ALTER TABLE bookings ADD COLUMN pickup_label text;
      ALTER TABLE bookings ADD COLUMN planned_pickup_time timestamptz;
      ALTER TABLE bookings ADD COLUMN dropoff_trip_leg_id uuid;
      ALTER TABLE bookings ADD COLUMN dropoff_fraction numeric(12,9);
      ALTER TABLE bookings ADD COLUMN dropoff_location geometry(Point,4326);
      ALTER TABLE bookings ADD COLUMN dropoff_label text;
      ALTER TABLE bookings ADD COLUMN planned_dropoff_time timestamptz;
      ALTER TABLE bookings ADD COLUMN fare_status varchar NOT NULL DEFAULT 'ESTIMATED';
      ALTER TABLE bookings ADD COLUMN estimated_total_amount numeric(12,2);
      ALTER TABLE bookings ADD COLUMN base_amount numeric(12,2);
      ALTER TABLE bookings ADD COLUMN discount_source varchar NOT NULL DEFAULT 'NONE';
      ALTER TABLE bookings ADD COLUMN discount_percent numeric(5,2) NOT NULL DEFAULT 0;
      ALTER TABLE bookings ADD COLUMN discount_amount numeric(12,2) NOT NULL DEFAULT 0;
      ALTER TABLE bookings ADD COLUMN platform_fee numeric(12,2);
      ALTER TABLE bookings ADD COLUMN driver_earnings numeric(12,2);
      ALTER TABLE bookings ADD COLUMN requested_at timestamptz NOT NULL DEFAULT now();
      ALTER TABLE bookings ADD COLUMN expires_at timestamptz;
      ALTER TABLE bookings ADD CONSTRAINT bookings_id_trip_unique UNIQUE (id,trip_id);
    `);
    else await r.query(`
      CREATE TABLE bookings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_code varchar NOT NULL UNIQUE,
        trip_id uuid NOT NULL REFERENCES trips(id), passenger_id uuid NOT NULL REFERENCES users(id),
        pickup_trip_leg_id uuid NOT NULL, pickup_fraction numeric(12,9) NOT NULL CHECK (pickup_fraction BETWEEN 0 AND 1),
        pickup_location geometry(Point,4326) NOT NULL, pickup_label text NOT NULL, planned_pickup_time timestamptz NOT NULL,
        dropoff_trip_leg_id uuid NOT NULL, dropoff_fraction numeric(12,9) NOT NULL CHECK (dropoff_fraction BETWEEN 0 AND 1),
        dropoff_location geometry(Point,4326) NOT NULL, dropoff_label text NOT NULL, planned_dropoff_time timestamptz NOT NULL,
        seats_booked int NOT NULL CHECK (seats_booked > 0),
        fare_status varchar NOT NULL DEFAULT 'ESTIMATED' CHECK (fare_status IN ('ESTIMATED','FINALIZED')),
        estimated_total_amount numeric(12,2), base_amount numeric(12,2), discount_source varchar NOT NULL DEFAULT 'NONE' CHECK (discount_source IN ('NONE','WISHLIST')),
        discount_percent numeric(5,2) NOT NULL DEFAULT 0, discount_amount numeric(12,2) NOT NULL DEFAULT 0,
        platform_fee numeric(12,2), total_amount numeric(12,2), driver_earnings numeric(12,2),
        status varchar NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONFIRMED','REJECTED','CANCELLED','COMPLETED','EXPIRED')),
        cancellation_reason text, cancelled_by uuid REFERENCES users(id),
        requested_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz, cancelled_at timestamptz,
        completed_at timestamptz, expires_at timestamptz,
        UNIQUE (id,trip_id),
        FOREIGN KEY (trip_id,pickup_trip_leg_id) REFERENCES trip_legs(trip_id,id),
        FOREIGN KEY (trip_id,dropoff_trip_leg_id) REFERENCES trip_legs(trip_id,id),
        CHECK (planned_pickup_time < planned_dropoff_time)
      );
    `);
    // Existing bookings keep their IDs and historical total_amount; reviews still point to the same rows.
    await r.query(`
      CREATE INDEX bookings_trip_status_idx ON bookings(trip_id,status);
      CREATE INDEX bookings_passenger_idx ON bookings(passenger_id);
      CREATE TABLE booking_segments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL, trip_id uuid NOT NULL,
        trip_leg_id uuid NOT NULL, start_fraction numeric(12,9) NOT NULL, end_fraction numeric(12,9) NOT NULL,
        seats_booked int NOT NULL CHECK (seats_booked > 0), segment_amount numeric(12,2) NOT NULL DEFAULT 0,
        finalized_at timestamptz, UNIQUE (booking_id,trip_leg_id),
        FOREIGN KEY (booking_id,trip_id) REFERENCES bookings(id,trip_id) ON DELETE CASCADE,
        FOREIGN KEY (trip_id,trip_leg_id) REFERENCES trip_legs(trip_id,id),
        CHECK (start_fraction >= 0 AND end_fraction <= 1 AND start_fraction < end_fraction)
      );
      CREATE INDEX booking_segments_trip_leg_idx ON booking_segments(trip_id,trip_leg_id);
    `);
    await r.query(`
      WITH eligible AS (
        SELECT t.id FROM trips t
        JOIN trip_pricing p ON p.trip_id=t.id
        WHERE (SELECT count(*) FROM trip_route_legs r WHERE r.trip_id=t.id AND r.distance_meters>0 AND r.duration_seconds>0 AND ST_IsValid(r.geometry) AND ST_Length(r.geometry::geography)>0)
            = (SELECT count(*)-1 FROM trip_stops s WHERE s.trip_id=t.id)
          AND (SELECT count(*) FROM trip_route_legs r WHERE r.trip_id=t.id)>0
          AND NOT EXISTS (SELECT 1 FROM trip_route_legs r WHERE r.trip_id=t.id AND NOT EXISTS (
            SELECT 1 FROM trip_stops a JOIN trip_stops b ON b.trip_id=a.trip_id AND b.sequence_order=a.sequence_order+1
            WHERE a.trip_id=t.id AND a.sequence_order=r.sequence_order))
      )
      INSERT INTO trip_legs(trip_id,route_leg_id,from_stop_id,to_stop_id,sequence_order,distance_meters,cost_per_km,segment_cost)
      SELECT r.trip_id,r.id,a.id,b.id,r.sequence_order,r.distance_meters,p.base_cost_per_km,
             round(r.distance_meters*p.base_cost_per_km/1000.0,2)
      FROM eligible e JOIN trip_route_legs r ON r.trip_id=e.id
      JOIN trip_stops a ON a.trip_id=r.trip_id AND a.sequence_order=r.sequence_order
      JOIN trip_stops b ON b.trip_id=r.trip_id AND b.sequence_order=r.sequence_order+1
      JOIN trip_pricing p ON p.trip_id=r.trip_id;
    `);
    if (legacyBookings) {
      await r.query(`
        UPDATE bookings b SET
          pickup_trip_leg_id=pickup_leg.id,pickup_fraction=0,
          pickup_location=ST_SetSRID(ST_MakePoint(pickup.longitude,pickup.latitude),4326),
          pickup_label=pickup.stop_name,planned_pickup_time=pickup.planned_departure_time,
          dropoff_trip_leg_id=dropoff_leg.id,dropoff_fraction=1,
          dropoff_location=ST_SetSRID(ST_MakePoint(dropoff.longitude,dropoff.latitude),4326),
          dropoff_label=dropoff.stop_name,planned_dropoff_time=dropoff.planned_arrival_time,
          requested_at=b.created_at,
          fare_status=CASE WHEN b.status::text='COMPLETED' THEN 'FINALIZED' ELSE 'ESTIMATED' END
        FROM trip_stops pickup,trip_stops dropoff,trip_legs pickup_leg,trip_legs dropoff_leg
        WHERE pickup.id=b.pickup_stop_id AND dropoff.id=b.dropoff_stop_id
          AND pickup.trip_id=b.trip_id AND dropoff.trip_id=b.trip_id
          AND pickup.sequence_order<dropoff.sequence_order
          AND pickup_leg.trip_id=b.trip_id AND pickup_leg.sequence_order=pickup.sequence_order
          AND dropoff_leg.trip_id=b.trip_id AND dropoff_leg.sequence_order=dropoff.sequence_order-1;
      `);
      const [missing] = await r.query(`SELECT count(*)::int AS total FROM bookings
        WHERE pickup_trip_leg_id IS NULL OR dropoff_trip_leg_id IS NULL
          OR planned_pickup_time>=planned_dropoff_time`);
      if (Number(missing.total) > 0)
        throw new Error(`${missing.total} booking cũ không ánh xạ được vào trip_legs; rollback toàn bộ migration.`);
      await r.query(`
        ALTER TABLE bookings ALTER COLUMN pickup_trip_leg_id SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN pickup_fraction SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN pickup_location SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN pickup_label SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN planned_pickup_time SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN dropoff_trip_leg_id SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN dropoff_fraction SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN dropoff_location SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN dropoff_label SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN planned_dropoff_time SET NOT NULL;
        ALTER TABLE bookings ALTER COLUMN pickup_stop_id DROP NOT NULL;
        ALTER TABLE bookings ALTER COLUMN dropoff_stop_id DROP NOT NULL;
        ALTER TABLE bookings ALTER COLUMN created_at DROP NOT NULL;
        ALTER TABLE bookings ALTER COLUMN updated_at DROP NOT NULL;
        ALTER TABLE bookings ALTER COLUMN total_amount DROP NOT NULL;
        ALTER TABLE bookings ALTER COLUMN status DROP DEFAULT;
        ALTER TABLE bookings ALTER COLUMN status TYPE varchar USING status::text;
        ALTER TABLE bookings ALTER COLUMN status SET DEFAULT 'PENDING';
        ALTER TABLE bookings ADD CONSTRAINT bookings_pickup_fraction_range CHECK (pickup_fraction BETWEEN 0 AND 1);
        ALTER TABLE bookings ADD CONSTRAINT bookings_dropoff_fraction_range CHECK (dropoff_fraction BETWEEN 0 AND 1);
        ALTER TABLE bookings ADD CONSTRAINT bookings_planned_time_order CHECK (planned_pickup_time<planned_dropoff_time);
        ALTER TABLE bookings ADD CONSTRAINT bookings_status_allowed CHECK (status IN ('PENDING','CONFIRMED','REJECTED','CANCELLED','COMPLETED','EXPIRED'));
        ALTER TABLE bookings ADD CONSTRAINT bookings_fare_status_allowed CHECK (fare_status IN ('ESTIMATED','FINALIZED'));
        ALTER TABLE bookings ADD CONSTRAINT bookings_discount_source_allowed CHECK (discount_source IN ('NONE','WISHLIST'));
        ALTER TABLE bookings ADD CONSTRAINT bookings_pickup_leg_same_trip FOREIGN KEY (trip_id,pickup_trip_leg_id) REFERENCES trip_legs(trip_id,id);
        ALTER TABLE bookings ADD CONSTRAINT bookings_dropoff_leg_same_trip FOREIGN KEY (trip_id,dropoff_trip_leg_id) REFERENCES trip_legs(trip_id,id);
        INSERT INTO booking_segments(booking_id,trip_id,trip_leg_id,start_fraction,end_fraction,seats_booked)
        SELECT b.id,b.trip_id,l.id,0,1,b.seats_booked
        FROM bookings b JOIN trip_stops pickup ON pickup.id=b.pickup_stop_id
          JOIN trip_stops dropoff ON dropoff.id=b.dropoff_stop_id
          JOIN trip_legs l ON l.trip_id=b.trip_id
            AND l.sequence_order>=pickup.sequence_order
            AND l.sequence_order<dropoff.sequence_order;
      `);
      const [unmapped] = await r.query(`SELECT count(*)::int AS total FROM bookings b
        JOIN trip_stops pickup ON pickup.id=b.pickup_stop_id
        JOIN trip_stops dropoff ON dropoff.id=b.dropoff_stop_id
        WHERE (SELECT count(*) FROM booking_segments s WHERE s.booking_id=b.id)
          <> dropoff.sequence_order-pickup.sequence_order`);
      if (Number(unmapped.total) > 0)
        throw new Error(`${unmapped.total} booking cũ thiếu booking_segments; rollback toàn bộ migration.`);
    }
    const [gaps] = await r.query(`SELECT count(*) AS total FROM trips t
      WHERE t.status='PUBLISHED' AND
      (SELECT count(*) FROM trip_route_legs route WHERE route.trip_id=t.id) <>
      (SELECT count(*) FROM trip_legs leg WHERE leg.trip_id=t.id)`);
    if (Number(gaps.total) > 0)
      console.warn(`Booking foundation: ${gaps.total} published trips lack complete route legs and are excluded from along-route search.`);
  }

  async down(r: QueryRunner): Promise<void> {
    // This migration may have upgraded populated legacy tables. An automatic DROP would also
    // cascade into historical reviews/payments; require an explicit, audited rollback plan.
    throw new Error('Không thể tự động hoàn tác booking foundation; cần kế hoạch rollback bảo toàn dữ liệu.');
  }
}
