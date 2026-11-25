import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { ConductAccountRole, ConductHistory, DeductConductInput } from './conduct.dto';
import { CONDUCT_RULES, conductBalance } from './conduct-policy';
import { lockConduct } from './conduct-gate';
import { NotificationDeliveryService } from '../notifications/services/notification-delivery.service';

@Injectable()
export class ConductService {
  constructor(private readonly db: DataSource, private readonly delivery: NotificationDeliveryService) {}

  history(userId: string, role: ConductAccountRole, page: number): Promise<ConductHistory> {
    if (!Number.isInteger(page) || page < 1 || page > 10000) throw new BadRequestException('Trang không hợp lệ.');
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const balance = await this.balance(m, userId, role);
      const rows = await m.query(`SELECT d.id,d.role,d.code,d.title,d.delta,d.reason,d.created_at AS "createdAt",
        d.occurred_at AS "occurredAt",d.trip_id AS "tripId",d.booking_id AS "bookingId",d.reverses,r.id AS "reversedBy"
        FROM conduct_decisions d LEFT JOIN conduct_decisions r ON r.reverses=d.id
        WHERE d.user_id=$1 AND d.role=$2 ORDER BY d.created_at DESC,d.id DESC LIMIT 21 OFFSET $3`, [userId, role, (page - 1) * 20]);
      return { balance, items: rows.slice(0, 20), hasMore: rows.length > 20 };
    });
  }

  async deduct(adminId: string, input: DeductConductInput): Promise<string> {
    const reason = this.reason(input.reason);
    const rule = CONDUCT_RULES.find(([code, role]) => code === input.code && (role === 'BOTH' || role === input.role));
    if (!rule || adminId === input.userId) throw new BadRequestException('Quy tắc hoặc tài khoản không hợp lệ.');
    if (input.occurredAt && (!Number.isFinite(input.occurredAt.getTime()) || input.occurredAt.getTime() > Date.now()))
      throw new BadRequestException('Thời điểm xảy ra không hợp lệ.');
    const result = await this.db.transaction(async (m) => {
      // Share the trip lock with lifecycle penalties and booking creation.
      const [trip] = await m.query('SELECT driver_id,status FROM trips WHERE id=$1 FOR UPDATE', [input.tripId]);
      if (!trip || trip.status === 'PUBLISHED') throw new BadRequestException('Chuyến liên quan chưa đủ điều kiện xử lý.');
      const [booking] = input.bookingId ? await m.query('SELECT passenger_id,status FROM bookings WHERE id=$1 AND trip_id=$2', [input.bookingId, input.tripId]) : [];
      if ((input.bookingId && !booking) || (input.role === 'DRIVER' && trip.driver_id !== input.userId)
        || (input.role === 'PASSENGER' && (!booking || booking.passenger_id !== input.userId || ['PENDING','REJECTED','EXPIRED'].includes(booking.status))))
        throw new BadRequestException('Tài khoản không khớp vai trò hoặc đặt chỗ liên quan.');
      await lockConduct(m, input.userId, input.role);
      if (input.role === 'DRIVER' && ['D01','D03'].includes(input.code) && (await m.query(`SELECT 1 FROM driver_violations
        WHERE driver_id=$1 AND trip_id=$2 AND penalty_action <> 'NONE' AND NOT is_forgiven`, [input.userId, input.tripId])).length)
        throw new ConflictException('Chuyến đã có xử lý theo cơ chế tài xế cũ.');
      const points = Math.min(rule[3], await this.balance(m, input.userId, input.role));
      if (!points) throw new ConflictException('Tài khoản đã hết điểm ở vai trò này.');
      const id = randomUUID();
      const rows = await m.query(`INSERT INTO conduct_decisions(id,user_id,admin_id,role,trip_id,booking_id,code,title,delta,reason,occurred_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id`,
        [id,input.userId,adminId,input.role,input.tripId,input.bookingId ?? null,input.code,rule[2],-points,reason,input.occurredAt ?? null]);
      if (!rows.length) throw new ConflictException('Tài khoản và vai trò này đã có quyết định cho chuyến.');
      const notices = await this.notice(m, id, input.userId, input.role, input.tripId, -points);
      return { id, notices };
    });
    await this.delivery.enqueueCreated(result.notices);
    return result.id;
  }

  async reverse(adminId: string, decisionId: string, message: string): Promise<string> {
    const reason = this.reason(message);
    const result = await this.db.transaction(async (m) => {
      const [decision] = await m.query('SELECT user_id,role,trip_id,delta FROM conduct_decisions WHERE id=$1 AND delta<0', [decisionId]);
      if (!decision) throw new NotFoundException('Không tìm thấy quyết định trừ điểm.');
      if (decision.user_id === adminId) throw new BadRequestException('Không thể tự đảo quyết định của mình.');
      await lockConduct(m, decision.user_id, decision.role);
      const id = randomUUID();
      const rows = await m.query(`INSERT INTO conduct_decisions(id,user_id,admin_id,role,trip_id,booking_id,code,title,delta,reason,reverses)
        SELECT $1,user_id,$2,role,trip_id,booking_id,code,title,-delta,$3,id FROM conduct_decisions WHERE id=$4
        ON CONFLICT DO NOTHING RETURNING id`, [id,adminId,reason,decisionId]);
      if (!rows.length) throw new ConflictException('Quyết định này đã được đảo.');
      const notices = await this.notice(m, id, decision.user_id, decision.role, decision.trip_id, -decision.delta);
      return { id, notices };
    });
    await this.delivery.enqueueCreated(result.notices);
    return result.id;
  }

  private notice(m: EntityManager, id: string, recipientId: string, role: ConductAccountRole, tripId: string, delta: number) {
    const roleLabel = role === ConductAccountRole.PASSENGER ? 'hành khách' : 'tài xế';
    return this.delivery.persist(m, { eventId: id, tripId, aggregateVersion: 1,
      type: role === ConductAccountRole.PASSENGER ? 'conduct.passenger' : 'conduct.driver',
      messages: [{ recipientId, title: delta < 0 ? 'Quyết định trừ điểm tuân thủ' : 'Quyết định hoàn điểm tuân thủ',
        body: `${delta < 0 ? 'Trừ' : 'Hoàn'} ${Math.abs(delta)} điểm ${roleLabel}. Xem chi tiết trong Tài khoản → Lịch sử vi phạm.` }] });
  }

  private async balance(m: EntityManager, userId: string, role: ConductAccountRole) {
    const [row] = await m.query('SELECT COALESCE(SUM(delta),0)::int AS delta FROM conduct_decisions WHERE user_id=$1 AND role=$2', [userId,role]);
    return conductBalance(row.delta);
  }

  private reason(value: string) {
    const reason = value.trim();
    if (!reason || reason.length > 1000) throw new BadRequestException('Cần nhập lý do từ 1 đến 1.000 ký tự.');
    return reason;
  }
}
