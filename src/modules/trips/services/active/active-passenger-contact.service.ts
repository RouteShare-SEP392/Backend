import { Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import { StorageService } from "../../../../core/storage/storage.service";

interface ContactRow {
  bookingId: string;
  userId: string;
  phone: string | null;
  avatar: string | null;
}
@Injectable()
export class ActivePassengerContactService {
  private readonly avatars = new Map<
    string,
    { url: Promise<string>; expires: number }
  >();
  constructor(
    private readonly db: DataSource,
    private readonly storage: StorageService,
  ) {}

  async load(actorId: string, tripId: string, bookingIds: string[]) {
    const result = new Map<
      string,
      { passengerPhone: string | null; passengerAvatarUrl: string | null }
    >();
    if (!bookingIds.length) return result;
    const rows: ContactRow[] = await this.db.query(
      `SELECT b.id AS "bookingId",u.id AS "userId",u.phone,u.avatar_url AS avatar
       FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN users u ON u.id=b.passenger_id
       WHERE t.id=$1 AND t.driver_id=$2 AND t.status='IN_PROGRESS'
       AND b.status='CONFIRMED' AND b.id=ANY($3::uuid[])
       AND NOT EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='ALIGHT')`,
      [tripId, actorId, [...new Set(bookingIds)]],
    );
    await Promise.all(
      rows.map(async (row) => {
        let avatar: string | null = null;
        if (row.avatar) {
          const key = `${row.userId}:${row.avatar}`;
          try {
            if (this.storage.isGoogleAvatar(row.avatar)) avatar = row.avatar;
            else {
              let cached = this.avatars.get(key);
              if (!cached || cached.expires <= Date.now()) {
                if (this.avatars.size >= 500) this.avatars.clear();
                cached = {
                  url: this.storage.getReadSasUrl(
                    row.avatar,
                    row.userId,
                    "AVATAR",
                  ),
                  expires: Date.now() + 10 * 60_000,
                };
                this.avatars.set(key, cached);
              }
              avatar = await cached.url;
            }
          } catch {
            this.avatars.delete(key); // A broken image must not block driving actions.
          }
        }
        result.set(row.bookingId, {
          passengerPhone: row.phone,
          passengerAvatarUrl: avatar,
        });
      }),
    );
    return result;
  }
}
