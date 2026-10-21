import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BookingDto, BookingPage } from '../dto/booking.dto';

const FIELDS = `b.id,b.booking_code AS "bookingCode",b.trip_id AS "tripId",b.status,
  b.seats_booked AS "seatsBooked",b.estimated_total_amount AS "estimatedTotalAmount",
  b.planned_pickup_time AS "plannedPickupTime",b.planned_dropoff_time AS "plannedDropoffTime",
  b.pickup_label AS "pickupLabel",b.dropoff_label AS "dropoffLabel",
  b.expires_at AS "expiresAt",b.requested_at AS "requestedAt"`;

@Injectable()
export class BookingQueryService {
  constructor(private readonly db: DataSource) {}

  async findForActor(actorId: string, bookingId: string): Promise<BookingDto> {
    const rows = await this.db.query(`SELECT ${FIELDS} FROM bookings b JOIN trips t ON t.id=b.trip_id
      WHERE b.id=$1 AND (b.passenger_id=$2 OR t.driver_id=$2)`, [bookingId, actorId]);
    if (!rows.length) throw new NotFoundException('Không tìm thấy đặt chỗ.');
    return Object.assign(new BookingDto(), rows[0]);
  }

  async listForActor(actorId: string, first = 20, after?: string): Promise<BookingPage> {
    if (!Number.isInteger(first) || first < 1 || first > 100) throw new BadRequestException('Số lượng đặt chỗ không hợp lệ.');
    let cursor: [string, string] | null = null;
    if (after) {
      try {
        const decoded = JSON.parse(Buffer.from(after, 'base64url').toString());
        if (!Array.isArray(decoded) || decoded.length !== 2 || !Number.isFinite(Date.parse(decoded[0])) ||
          !/^[0-9a-f-]{36}$/i.test(decoded[1])) throw new Error();
        cursor = decoded as [string, string];
      } catch {throw new BadRequestException('Vị trí phân trang không hợp lệ.');}
    }
    const rows = await this.db.query(`SELECT ${FIELDS},
      to_char(b.requested_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM bookings b JOIN trips t ON t.id=b.trip_id
      WHERE (b.passenger_id=$1 OR t.driver_id=$1)
      ${cursor ? 'AND (b.requested_at,b.id)<($3::timestamptz,$4::uuid)' : ''}
      ORDER BY b.requested_at DESC,b.id DESC LIMIT $2`,
      cursor ? [actorId, first+1, ...cursor] : [actorId, first+1]);
    const items = rows.slice(0, first).map((row: any) => Object.assign(new BookingDto(), row));
    const last = rows[Math.min(first, rows.length)-1];
    return {items, hasNextPage: rows.length > first,
      endCursor: last ? Buffer.from(JSON.stringify([last.cursor_time,last.id])).toString('base64url') : null};
  }
}
