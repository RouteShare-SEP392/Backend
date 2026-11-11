import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { SettingsService } from "../../settings/services/settings.service";
import { StorageService } from "../../../core/storage/storage.service";

interface Preference {
  passengerId: string;
  discountPercent: number;
  active: boolean;
}

@Injectable()
export class RepeatPassengerPreferencesService {
  constructor(
    private readonly database: DataSource,
    private readonly settings: SettingsService,
    private readonly storage: StorageService,
  ) {}

  async forBooking(driverId: string, bookingId: string) {
    const { repeatPassengerDiscountMaxPercent: maxPercent } = await this.settings.getAppSettings();
    const [row] = await this.database.query(
      `SELECT b.passenger_id AS "passengerId", p.discount_percent AS "discountPercent", p.is_active AS active
       FROM bookings b JOIN trips t ON t.id = b.trip_id
       JOIN booking_stop_events e ON e.booking_id = b.id AND e.event_type = 'ALIGHT'
       LEFT JOIN driver_passenger_preferences p
         ON p.driver_id = t.driver_id AND p.passenger_id = b.passenger_id
       WHERE b.id = $2 AND t.driver_id = $1`,
      [driverId, bookingId],
    );
    if (!row) throw new NotFoundException("Không tìm thấy lượt trả khách hợp lệ.");
    return { preference: row.discountPercent == null ? null : row, maxPercent };
  }

  async save(driverId: string, bookingId: string, rate: number) {
    return this.database.transaction(async (manager) => {
      // Use the same lock as the admin settings update to serialize cap validation.
      await manager.query("SELECT pg_advisory_xact_lock_shared($1, $2)", [1791676800, 1]);
      const { repeatPassengerDiscountMaxPercent: maxPercent } =
        await this.settings.getAppSettings(manager);
      if (!Number.isInteger(rate) || rate < 5 || rate > maxPercent || rate % 5 !== 0) {
        return { preference: null, maxPercent };
      }

      const rows: Preference[] = await manager.query(
        `INSERT INTO driver_passenger_preferences (driver_id, passenger_id, discount_percent)
         SELECT t.driver_id, b.passenger_id, $3
         FROM bookings b
         JOIN trips t ON t.id = b.trip_id
         WHERE b.id = $2 AND t.driver_id = $1 AND b.passenger_id <> $1
           AND EXISTS (
             SELECT 1 FROM booking_stop_events e
             WHERE e.booking_id = b.id AND e.event_type = 'ALIGHT'
           )
         ON CONFLICT (driver_id, passenger_id) DO UPDATE
           SET discount_percent = EXCLUDED.discount_percent, is_active = true
         RETURNING passenger_id AS "passengerId", discount_percent AS "discountPercent",
                   is_active AS active`,
        [driverId, bookingId, rate],
      );
      if (!rows[0]) throw new NotFoundException("Không tìm thấy lượt trả khách hợp lệ.");
      return { preference: rows[0], maxPercent };
    });
  }

  async disable(driverId: string, passengerId: string): Promise<Preference> {
    const [preference]: Preference[] = await this.database.query(
      `WITH updated AS (
         UPDATE driver_passenger_preferences SET is_active = false
         WHERE driver_id = $1 AND passenger_id = $2
         RETURNING passenger_id, discount_percent, is_active
       )
       SELECT passenger_id AS "passengerId", discount_percent AS "discountPercent",
              is_active AS active FROM updated`,
      [driverId, passengerId],
    );
    if (!preference) throw new NotFoundException("Không tìm thấy khách quen.");
    return preference;
  }

  async list(driverId: string, after: string | undefined, limit: number) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException("Số khách mỗi trang phải từ 1 đến 50.");
    }
    const { repeatPassengerDiscountMaxPercent: maxPercent } =
      await this.settings.getAppSettings();
    const rows = await this.database.query(
      `SELECT p.passenger_id AS "passengerId", p.discount_percent AS "discountPercent",
              p.is_active AS active, u.full_name AS "name", u.avatar_url AS "storedAvatar", ride.*
       FROM driver_passenger_preferences p
       JOIN users u ON u.id = p.passenger_id
       JOIN LATERAL (
         SELECT b.id AS "bookingId", b.planned_pickup_time AS "pickupTime",
                b.pickup_label AS "pickupLabel", b.dropoff_label AS "dropoffLabel",
                max(e.occurred_at) AS "latestRideAt", count(*) OVER ()::int AS "sharedRideCount"
         FROM bookings b
         JOIN trips t ON t.id = b.trip_id AND t.driver_id = p.driver_id
         JOIN booking_stop_events e ON e.booking_id = b.id AND e.event_type = 'ALIGHT'
         WHERE b.passenger_id = p.passenger_id
         GROUP BY b.id
         ORDER BY "latestRideAt" DESC, b.id DESC LIMIT 1
       ) ride ON true
       WHERE p.driver_id = $1 AND ($2::uuid IS NULL OR p.passenger_id > $2)
       ORDER BY p.passenger_id LIMIT $3`,
      [driverId, after ?? null, limit + 1],
    );
    const withAvatar = async <T extends { storedAvatar: string | null; passengerId: string }>({ storedAvatar, ...row }: T) => {
      const avatarUrl = !storedAvatar ? null : this.storage.isGoogleAvatar(storedAvatar)
        ? storedAvatar
        : await this.storage.getReadSasUrl(storedAvatar, row.passengerId, "AVATAR").catch(() => null);
      return { ...row, avatarUrl };
    };
    const recentRows = after ? [] : await this.database.query(
      `SELECT latest.*, u.full_name AS name, u.avatar_url AS "storedAvatar"
       FROM (
         SELECT DISTINCT ON (b.passenger_id)
                b.passenger_id AS "passengerId", b.id AS "bookingId",
                b.pickup_label AS "pickupLabel", b.dropoff_label AS "dropoffLabel",
                max(e.occurred_at) AS "latestRideAt",
                count(*) OVER (PARTITION BY b.passenger_id)::int AS "sharedRideCount"
         FROM trips t
         JOIN bookings b ON b.trip_id = t.id
         JOIN booking_stop_events e ON e.booking_id = b.id AND e.event_type = 'ALIGHT'
         WHERE t.driver_id = $1 AND b.passenger_id <> $1
           AND NOT EXISTS (
             SELECT 1 FROM driver_passenger_preferences p
             WHERE p.driver_id = $1 AND p.passenger_id = b.passenger_id
           )
         GROUP BY b.id
         ORDER BY b.passenger_id, "latestRideAt" DESC, b.id DESC
       ) latest
       JOIN users u ON u.id = latest."passengerId"
       ORDER BY latest."latestRideAt" DESC, latest."bookingId" DESC
       LIMIT 5`,
      [driverId],
    );
    const [items, recent] = await Promise.all([
      Promise.all(rows.slice(0, limit).map(withAvatar)),
      Promise.all(recentRows.map(withAvatar)),
    ]);
    return { items, recent, maxPercent, nextCursor: rows.length > limit ? rows[limit - 1].passengerId : null };
  }
}
