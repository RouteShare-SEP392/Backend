import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';

@Injectable()
export class IncidentHandlingService {
  constructor(private readonly db: DataSource, private readonly delivery: NotificationDeliveryService) {}

  async claim(actor: string, id: string) {
    const rows = await this.db.query(`WITH claimed AS (
      UPDATE booking_incident_reports SET assigned_admin_id=$2, claimed_at=clock_timestamp()
      WHERE id=$1 AND assigned_admin_id IS NULL AND resolved_at IS NULL RETURNING id)
      SELECT id FROM claimed`, [id,actor]);
    if (!rows.length) throw new ConflictException('Báo cáo không còn trong hàng đợi.');
    return true;
  }

  async publish(actor: string, id: string, response: string, internalNote?: string) {
    const body = response.trim(), note = internalNote?.trim() || null;
    if (!body || body.length > 500 || (note?.length ?? 0) > 2000 || body.includes('\0') || note?.includes('\0'))
      throw new BadRequestException('Kiểm tra nội dung phản hồi và ghi chú.');
    const notices = await this.db.transaction(async manager => {
      const [report] = await manager.query(`WITH resolved AS (
        UPDATE booking_incident_reports SET resolved_at=clock_timestamp(), response=$3, internal_note=$4
        WHERE id=$1 AND assigned_admin_id=$2 AND resolved_at IS NULL
        RETURNING reporter_id, booking_id, enrollment_id)
        SELECT * FROM resolved`, [id,actor,body,note]);
      if (!report) throw new ConflictException('Báo cáo không còn thuộc quyền xử lý của bạn.');
      return this.delivery.persist(manager, {
        eventId: randomUUID(), type: 'CONVERSATION_REPORT_RESOLVED', aggregateVersion: 1,
        ...(report.booking_id ? {bookingId: report.booking_id} : {recurringEnrollmentId: report.enrollment_id}),
        messages: [{recipientId: report.reporter_id, title: 'Kết quả báo cáo hội thoại', body}],
      });
    });
    // The outbox retries failed pushes independently of the persisted inbox.
    await this.delivery.enqueueCreated(notices).catch(() => undefined);
    return true;
  }
}
