import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BookingCommandService } from './booking-command.service';

@Injectable()
export class PendingBookingExpiryService {
  private readonly logger = new Logger(PendingBookingExpiryService.name);
  private cursor: {expiresAt: Date; id: string} | null = null;
  constructor(private readonly db: DataSource, private readonly bookings: BookingCommandService) {}

  async processBatch(limit: number): Promise<number> {
    const size = Math.max(1, Math.min(limit, 50));
    const rows: Array<{id: string; expires_at: Date}> = await this.db.query(`SELECT id,expires_at FROM bookings
      WHERE status='PENDING' AND expires_at<=clock_timestamp()
        AND ($2::timestamptz IS NULL OR (expires_at,id)>($2::timestamptz,$3::uuid))
      ORDER BY expires_at,id LIMIT $1`, [size, this.cursor?.expiresAt ?? null, this.cursor?.id ?? null]);
    if (!rows.length) {this.cursor = null; return 0;}
    const last = rows[rows.length-1];
    this.cursor = rows.length === size ? {expiresAt: last.expires_at, id: last.id} : null;
    let expired = 0;
    for (const row of rows) {
      try { if (await this.bookings.expireDue(row.id)) expired++; }
      catch (error) { this.logger.error(`Không thể hết hạn đặt chỗ ${row.id}.`, error); }
    }
    return expired;
  }
}
