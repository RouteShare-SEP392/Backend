import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdminConductPage, AdminConductTripMatch } from '../dto/conduct.dto';

/** Existing lifecycle evidence only; no report adjudication or points writes. */
@Injectable()
export class AdminConductService {
  constructor(private readonly db: DataSource) {}

  /** Lets an admin pick the trip a complaint is about from what people actually know, not its internal ID. */
  async findTrips(search: string): Promise<AdminConductTripMatch[]> {
    const term = search.trim();
    if (term.length < 2 || term.length > 100 || term.includes('\0'))
      throw new BadRequestException('Nhập từ 2 đến 100 ký tự để tìm chuyến.');
    const digits = /^[+\d\s.()-]+$/.test(term) ? term.replace(/\D/g, '') : '';
    // The last nine digits are the same for 09…, 84… and +84… spellings of one number.
    const phone = digits.length >= 9 ? digits.slice(-9) : null;
    return this.db.query(`WITH people AS (
        SELECT id FROM users WHERE strpos(lower(full_name), lower($1)) > 0
          OR right(regexp_replace(phone, '\D', '', 'g'), 9) = $2
      ), matches AS (
        SELECT trip_id, id AS booking_id FROM bookings
        WHERE strpos(upper(booking_code), upper($1)) > 0 OR passenger_id IN (SELECT id FROM people)
        UNION ALL
        SELECT id, NULL FROM trips WHERE driver_id IN (SELECT id FROM people)
      )
      SELECT t.id AS "tripId", t.status, t.departure_time AS "departureTime", d.full_name AS "driverName",
        (SELECT stop_name FROM trip_stops WHERE trip_id = t.id ORDER BY sequence_order LIMIT 1) AS origin,
        (SELECT stop_name FROM trip_stops WHERE trip_id = t.id ORDER BY sequence_order DESC LIMIT 1) AS destination,
        b.id AS "bookingId", b.booking_code AS "bookingCode", p.full_name AS "passengerName"
      FROM matches m JOIN trips t ON t.id = m.trip_id JOIN users d ON d.id = t.driver_id
      LEFT JOIN bookings b ON b.id = m.booking_id LEFT JOIN users p ON p.id = b.passenger_id
      ORDER BY t.status = 'PUBLISHED', t.departure_time DESC, t.id, b.id LIMIT 20`, [term, phone]);
  }

  async history(page: number): Promise<AdminConductPage> {
    if (!Number.isInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException('Trang lịch sử không hợp lệ.');
    return this.db.transaction('REPEATABLE READ', async (manager) => {
      const [count] = await manager.query('SELECT count(*)::int AS total FROM driver_violations');
      const items = await manager.query(`SELECT v.id,v.driver_id AS "driverId",u.full_name AS "driverName",
        v.trip_id AS "tripId",v.violation_type::text AS "violationType",v.penalty_action::text AS "penaltyAction",
        v.affected_passengers_count AS "affectedPassengersCount",v.penalty_until AS "penaltyUntil",
        v.is_forgiven AS "isForgiven",v.forgiven_reason AS "forgivenReason",v.created_at AS "createdAt"
        FROM driver_violations v JOIN users u ON u.id=v.driver_id
        ORDER BY v.created_at DESC,v.id DESC LIMIT 20 OFFSET $1`, [(page - 1) * 20]);
      return { items, total: count.total };
    });
  }
}
