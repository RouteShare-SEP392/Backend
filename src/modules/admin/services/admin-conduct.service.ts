import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdminConductPage } from '../dto/conduct.dto';

/** Existing lifecycle evidence only; no report adjudication or points writes. */
@Injectable()
export class AdminConductService {
  constructor(private readonly db: DataSource) {}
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
