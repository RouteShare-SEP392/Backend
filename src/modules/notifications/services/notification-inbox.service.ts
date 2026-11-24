import { formatNotificationMoney } from "./notification-money";
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
export class NotificationInbox {
    constructor(private readonly db: DataSource) { }
    private map(n: any) { return { id: n.id, notificationType: n.notification_type, bookingId: n.booking_id, tripId: n.trip_id, recurringTemplateId: n.recurring_template_id ?? null, recurringEnrollmentId: n.recurring_enrollment_id ?? null, recurringManagementId: n.recurring_management_id ?? null, supportCaseId: n.support_case_id ?? null, title: n.title, body: formatNotificationMoney(n.body), expiresAt: n.expires_at ?? null, createdAt: n.created_at, readAt: n.read_at }; }
    async list(userId: string, first: number, after?: string) {
        if (!Number.isInteger(first) || first < 1 || first > 100)
            throw new BadRequestException('Số lượng thông báo không hợp lệ.');
        let cursor: any;
        if (after) {
            try {
                cursor = JSON.parse(Buffer.from(after, 'base64url').toString());
                if (!Array.isArray(cursor) || cursor.length !== 2 || !/^\d{4}-/.test(cursor[0]) || !Number.isFinite(Date.parse(cursor[0])) ||
                    !/^[0-9a-f-]{36}$/i.test(cursor[1]))
                    throw new Error();
            }
            catch {
                throw new BadRequestException('Vị trí phân trang không hợp lệ.');
            }
        }
        const rows = await this.db.query(`SELECT notifications.*, (SELECT expires_at FROM recurring_publication_reminder_expiries WHERE notification_id=notifications.id) AS expires_at,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time FROM notifications WHERE recipient_id=$1 AND notification_type NOT IN ('booking.chat.message','enrollment.chat.message')
      ${cursor ? 'AND (created_at,id)<($3::timestamptz,$4::uuid)' : ''} ORDER BY created_at DESC,id DESC LIMIT $2`, cursor ? [userId, first + 1, ...cursor] : [userId, first + 1]);
        const more = rows.length > first, items = rows.slice(0, first), last = items[items.length - 1];
        return { items: items.map(n => this.map(n)), hasNextPage: more, endCursor: last ? Buffer.from(JSON.stringify([last.cursor_time, last.id])).toString('base64url') : null };
    }
    async markRead(userId: string, id: string) {
        // PostgreSQL UPDATE returns [returned rows, affected count], unlike SELECT.
        const [rows] = await this.db.query(`UPDATE notifications SET read_at=COALESCE(read_at,clock_timestamp()) WHERE id=$1 AND recipient_id=$2 RETURNING notifications.*, (SELECT expires_at FROM recurring_publication_reminder_expiries WHERE notification_id=notifications.id) AS expires_at`, [id, userId]);
        if (!rows.length)
            throw new NotFoundException('Không tìm thấy thông báo.');
        return this.map(rows[0]);
    }
}
