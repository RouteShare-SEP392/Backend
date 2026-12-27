import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdminOverview } from '../dto/overview.dto';

const DAY = (column: string) => `(${column} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

@Injectable()
export class AdminOverviewService {
  constructor(private readonly db: DataSource) {}

  async read(days: number): Promise<AdminOverview> {
    if (!Number.isInteger(days) || days < 1 || days > 90)
      throw new BadRequestException('Khoảng thống kê từ 1 đến 90 ngày.');
    return this.db.transaction('REPEATABLE READ', async (manager) => {
      // Today is unfinished, so the previous period also stops at this time of day.
      const [current, previous] = await manager.query(`WITH bounds AS (
          SELECT (${DAY('now()')} - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS since, now() AS until
        ), periods AS (
          SELECT 0 AS n, since, until FROM bounds
          UNION ALL SELECT 1, since - make_interval(days => $1::int), until - make_interval(days => $1::int) FROM bounds
        )
        SELECT u.*, t.*, b.*, m.*, s.*, r.* FROM periods p
        CROSS JOIN LATERAL (SELECT count(*)::int AS "newUsers" FROM users WHERE created_at >= since AND created_at <= until) u
        CROSS JOIN LATERAL (SELECT count(*)::int AS trips,
            count(*) FILTER (WHERE status = 'COMPLETED')::int AS "completedTrips",
            count(*) FILTER (WHERE status = 'CANCELLED')::int AS "cancelledTrips",
            count(DISTINCT driver_id) FILTER (WHERE status = 'COMPLETED')::int AS "activeDrivers"
          FROM trips WHERE status <> 'DRAFT' AND departure_time >= since AND departure_time <= until) t
        CROSS JOIN LATERAL (SELECT count(*)::int AS bookings,
            count(*) FILTER (WHERE confirmed_at IS NOT NULL)::int AS "acceptedBookings",
            count(*) FILTER (WHERE status = 'CANCELLED')::int AS "cancelledBookings"
          FROM bookings WHERE requested_at >= since AND requested_at <= until) b
        CROSS JOIN LATERAL (SELECT coalesce(sum(receipt_confirmed_amount), 0)::float8 AS "passengerPaid"
          FROM bookings WHERE receipt_confirmed_at >= since AND receipt_confirmed_at <= until) m
        CROSS JOIN LATERAL (SELECT count(*)::int AS "supportCases"
          FROM support_cases WHERE created_at >= since AND created_at <= until) s
        CROSS JOIN LATERAL (SELECT count(*)::int AS reviews, avg(rating)::float8 AS "averageRating"
          FROM reviews WHERE created_at >= since AND created_at <= until) r
        ORDER BY p.n`, [days]);
      const daily = await manager.query(`WITH events AS (
          SELECT ${DAY('created_at')} AS day, 1 AS users, 0 AS trips, 0 AS bookings, 0::numeric AS paid FROM users WHERE created_at <= now()
          UNION ALL SELECT ${DAY('departure_time')}, 0, 1, 0, 0 FROM trips WHERE status = 'COMPLETED' AND departure_time <= now()
          UNION ALL SELECT ${DAY('requested_at')}, 0, 0, 1, 0 FROM bookings WHERE requested_at <= now()
          UNION ALL SELECT ${DAY('receipt_confirmed_at')}, 0, 0, 0, receipt_confirmed_amount FROM bookings WHERE receipt_confirmed_at <= now()
        )
        SELECT to_char(d.day, 'YYYY-MM-DD') AS date, coalesce(sum(users), 0)::int AS "newUsers", coalesce(sum(trips), 0)::int AS "completedTrips",
          coalesce(sum(bookings), 0)::int AS bookings, coalesce(sum(paid), 0)::float8 AS "passengerPaid"
        FROM generate_series(${DAY('now()')} - ($1::int - 1), ${DAY('now()')}, interval '1 day') d(day)
        LEFT JOIN events e ON e.day = d.day::date GROUP BY d.day ORDER BY d.day`, [days]);
      const [open] = await manager.query(`SELECT count(*)::int AS count FROM support_cases WHERE status <> 'RESOLVED'`);
      return { current, previous, openSupportCases: open.count, daily };
    });
  }
}
