import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Trip } from '../../trips/entities/trip.entity';
import { AdminPageInput, AdminTripsInput, AdminUsersInput } from '../dto/admin.dto';

// Fixed server-owned projections: never accept client SQL/table/column names.
const RECORD_SOURCES = {
  bookings: `SELECT b.id,b.booking_code AS reference,u.full_name AS subject,b.status,
    b.total_amount::text AS amount,concat(b.pickup_label,' → ',b.dropoff_label,' · ',b.fare_status) AS detail,b.requested_at AS "createdAt"
    FROM bookings b JOIN users u ON u.id=b.passenger_id`,
  reviews: `SELECT r.id,b.booking_code AS reference,u.full_name AS subject,r.role::text AS status,
    NULL::text AS amount,concat(r.rating,'/5 · ',coalesce(r.comment,'')) AS detail,r.created_at AS "createdAt"
    FROM reviews r JOIN bookings b ON b.id=r.booking_id JOIN users u ON u.id=r.reviewer_id`,
  notifications: `SELECT n.id,coalesce(n.booking_id::text,n.trip_id::text,n.id::text) AS reference,u.full_name AS subject,
    CASE WHEN n.read_at IS NULL THEN 'UNREAD' ELSE 'READ' END AS status,NULL::text AS amount,
    n.title AS detail,n.created_at AS "createdAt" FROM notifications n JOIN users u ON u.id=n.recipient_id`,
} as const;

@Injectable()
export class AdminReadService {
  constructor(private readonly db: DataSource) {}

  async dashboard() {
    return this.db.transaction('REPEATABLE READ', async (manager) => {
      const [stats] = await manager.query(`SELECT
        (SELECT count(*)::int FROM users) AS "totalUsers",
        (SELECT count(*)::int FROM users WHERE created_at >= ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-6)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS "newUsersLast7Days",
        (SELECT count(*)::int FROM driver_profiles WHERE verification_status='APPROVED') AS "approvedDrivers",
        (SELECT count(*)::int FROM driver_verifications WHERE status='PENDING') AS "pendingDriverVerifications",
        (SELECT count(*)::int FROM vehicle_verifications WHERE status='PENDING') AS "pendingVehicleVerifications",
        (SELECT count(*)::int FROM trips WHERE status IN ('PUBLISHED','IN_PROGRESS')) AS "activeTrips",
        (SELECT count(*)::int FROM driver_violations WHERE NOT is_forgiven) AS "openViolations"`);
      const tripsByStatus = await manager.query('SELECT status,count(*)::int AS count FROM trips GROUP BY status ORDER BY status');
      const signupsByDay = await manager.query(`SELECT to_char(d.day,'YYYY-MM-DD') AS date,count(u.id)::int AS count
        FROM generate_series((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-6,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,interval '1 day') d(day)
        LEFT JOIN users u ON (u.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=d.day::date GROUP BY d.day ORDER BY d.day`);
      return { ...stats, tripsByStatus, signupsByDay };
    });
  }

  private paging(input: AdminPageInput) {
    const page = input.page ?? 1, pageSize = input.pageSize ?? 10;
    if (!Number.isInteger(page) || page < 1 || page > 100000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || (input.search?.length ?? 0) > 100)
      throw new BadRequestException('Bộ lọc phân trang không hợp lệ.');
    return { page, pageSize, offset: (page - 1) * pageSize };
  }

  async users(input: AdminUsersInput) {
    const { page, pageSize, offset } = this.paging(input);
    const q = this.db.getRepository(User).createQueryBuilder('u');
    if (input.search?.trim()) q.andWhere('(u.fullName ILIKE :term OR u.email ILIKE :term OR u.phone ILIKE :term)', { term: `%${input.search.trim()}%` });
    if (input.role) q.andWhere('u.role=:role', { role: input.role });
    if (input.status) q.andWhere('u.status=:status', { status: input.status });
    const [items, total] = await q.orderBy('u.createdAt', 'DESC').addOrderBy('u.id', 'DESC').skip(offset).take(pageSize).getManyAndCount();
    return { items, total, page, pageSize };
  }

  async user(id: string) {
    const user = await this.db.getRepository(User).findOne({ where: { id }, relations: { driverProfile: { vehicles: true, verifications: true } } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng.');
    return user;
  }

  async trips(input: AdminTripsInput) {
    const { page, pageSize, offset } = this.paging(input);
    const q = this.db.getRepository(Trip).createQueryBuilder('t')
      .leftJoinAndSelect('t.driver', 'driver').leftJoinAndSelect('t.pricing', 'pricing').leftJoinAndSelect('t.stops', 'stops');
    if (input.status) q.andWhere('t.status=:status', { status: input.status });
    if (input.search?.trim()) q.andWhere(`(driver.fullName ILIKE :term OR EXISTS(SELECT 1 FROM trip_stops s WHERE s.trip_id=t.id AND s.stop_name ILIKE :term))`, { term: `%${input.search.trim()}%` });
    const [items, total] = await q.orderBy('t.departureTime', 'DESC').addOrderBy('t.id', 'DESC').skip(offset).take(pageSize).getManyAndCount();
    for (const item of items) item.stops.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    return { items, total, page, pageSize };
  }

  async trip(id: string) {
    const trip = await this.db.getRepository(Trip).findOne({ where: { id }, relations: { driver: true, vehicle: true, stops: true, pricing: true } });
    if (!trip) throw new NotFoundException('Không tìm thấy chuyến đi.');
    trip.stops.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    return trip;
  }

  async records(section: string, input: AdminPageInput) {
    const { page, pageSize, offset } = this.paging(input);
    if (!Object.prototype.hasOwnProperty.call(RECORD_SOURCES, section)) throw new BadRequestException('Phân hệ chưa hỗ trợ tra cứu.');
    const source = RECORD_SOURCES[section as keyof typeof RECORD_SOURCES];
    const term = `%${input.search?.trim() ?? ''}%`;
    // REPEATABLE READ keeps count and rows on a consistent snapshot.
    return this.db.transaction('REPEATABLE READ', async (manager) => {
      const from = `FROM (${source}) record WHERE (reference ILIKE $1 OR subject ILIKE $1 OR coalesce(detail,'') ILIKE $1)`;
      const [count] = await manager.query(`SELECT count(*)::int AS total ${from}`, [term]);
      const items = await manager.query(`SELECT * ${from} ORDER BY "createdAt" DESC,id DESC LIMIT $2 OFFSET $3`, [term, pageSize, offset]);
      return { items, total: count.total, page, pageSize };
    });
  }
}
