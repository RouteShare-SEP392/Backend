import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { ConductAccountRole, ConductDecision, ConductDeductionPreview, ConductHistory, DeductConductInput } from './conduct.dto';
import { CONDUCT_TOPICS } from './conduct-policy';
import { SaveConductRuleInput } from './conduct.dto';
import { catalog, saveRule } from './services/rules';
import { lockConduct, readMonthlyConductBalance } from './conduct-gate';
import { NotificationDeliveryService } from '../notifications/services/notification-delivery.service';

const ALREADY_DECIDED = 'Tài khoản và vai trò này đã có quyết định cho chuyến.';

@Injectable()
export class ConductService {
  constructor(private readonly db: DataSource, private readonly delivery: NotificationDeliveryService) {}

  catalog(includeInactive: boolean) { return catalog(this.db.manager, includeInactive); }

  saveRule(actor: string, input: SaveConductRuleInput) {
    return this.db.transaction(m => saveRule(m, actor, input));
  }

  history(userId: string, role: ConductAccountRole, page: number): Promise<ConductHistory> {
    if (!Number.isInteger(page) || page < 1 || page > 10000) throw new BadRequestException('Trang không hợp lệ.');
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const balance = await readMonthlyConductBalance(m, userId, role);
      const rows = await m.query(`SELECT (SELECT topic_id FROM conduct_rules WHERE code=d.code) AS "topicId",d.id,d.role,d.code,d.title,d.delta,d.reason,d.created_at AS "createdAt",
        d.occurred_at AS "occurredAt",d.trip_id AS "tripId",d.booking_id AS "bookingId",d.reverses,r.id AS "reversedBy"
        FROM conduct_decisions d LEFT JOIN conduct_decisions r ON r.reverses=d.id
        WHERE d.user_id=$1 AND d.role=$2 ORDER BY d.created_at DESC,d.id DESC LIMIT 21 OFFSET $3`, [userId, role, (page - 1) * 20]);
      const items = (rows as (Omit<ConductDecision, 'topicLabel'> & {topicId:string})[]).slice(0, 20).map((row) => ({
        ...row,
        topicLabel: CONDUCT_TOPICS.find(t => t.id === row.topicId)?.label ?? null,
      }));
      return { balance, items, hasMore: rows.length > 20 };
    });
  }

  async deduct(adminId: string, input: DeductConductInput): Promise<string> {
    const result = await this.db.transaction((m) => this.recordDeduction(m, adminId, input));
    await this.delivery.enqueueCreated(result.notices);
    return result.id;
  }

  async deductFromCase(adminId: string, caseId: string, code: string, reason: string, expectedVersion?: number): Promise<string> {
    const result = await this.db.transaction(async (m) =>
      this.recordDeduction(m, adminId, await this.caseSubject(m, adminId, caseId, code, reason, expectedVersion), caseId));
    await this.delivery.enqueueCreated(result.notices).catch(() => {
      // The persisted push outbox retries delivery independently of the decision.
    });
    return result.id;
  }

  /** Runs every check of a real deduction and reports its effect without recording anything. */
  previewCaseDeduction(adminId: string, caseId: string, code: string, expectedVersion?: number): Promise<ConductDeductionPreview> {
    return this.db.transaction(async (m) => {
      const input = await this.caseSubject(m, adminId, caseId, code, '', expectedVersion);
      const { rule, points, balance, decidedAt } = await this.assessDeduction(m, adminId, input);
      const [{ taken, resetsAt }] = await m.query(`SELECT EXISTS (SELECT 1 FROM conduct_decisions
          WHERE support_case_id=$4 OR (user_id=$1 AND role=$2 AND trip_id=$3 AND delta<0)) AS taken,
        (date_trunc('month', $5::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh' AS "resetsAt"`,
      [input.userId, input.role, input.tripId, caseId, decidedAt]);
      if (taken) throw new ConflictException(ALREADY_DECIDED);
      return { standardPoints: rule.points, points, balance, balanceAfter: balance - points, resetsAt };
    });
  }

  private async caseSubject(m: EntityManager, adminId: string, caseId: string, code: string, reason: string, expectedVersion?: number) {
    const [subject] = await m.query(`SELECT c.reporter_id, c.booking_id AS "bookingId", b.trip_id AS "tripId",
      b.passenger_id, t.driver_id FROM support_cases c
      JOIN bookings b ON b.id = c.booking_id JOIN trips t ON t.id = b.trip_id
      WHERE c.id = $1 AND c.assigned_admin_id = $2 AND c.status = 'ASSIGNED'
      AND c.reporter_id IN (b.passenger_id, t.driver_id) FOR UPDATE OF c`, [caseId, adminId]);
    if (!subject) throw new ConflictException('Hồ sơ phải có lượt đặt và đang được giao cho bạn xử lý.');
    const targetIsDriver = subject.reporter_id === subject.passenger_id;
    return {
      userId: targetIsDriver ? subject.driver_id : subject.passenger_id,
      role: targetIsDriver ? ConductAccountRole.DRIVER : ConductAccountRole.PASSENGER,
      tripId: subject.tripId, bookingId: subject.bookingId, code, reason, expectedVersion,
    };
  }

  private async recordDeduction(m: EntityManager, adminId: string, input: DeductConductInput, caseId?: string) {
    const reason = this.reason(input.reason);
    const { rule, points, decidedAt } = await this.assessDeduction(m, adminId, input);
    const id = randomUUID();
    const rows = await m.query(`INSERT INTO conduct_decisions(id,user_id,admin_id,role,trip_id,booking_id,code,title,delta,reason,occurred_at,created_at,support_case_id,rule_version)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT DO NOTHING RETURNING id`,
      [id,input.userId,adminId,input.role,input.tripId,input.bookingId ?? null,input.code,rule.title,-points,reason,input.occurredAt ?? null,decidedAt,caseId ?? null,rule.version]);
    if (!rows.length) throw new ConflictException(ALREADY_DECIDED);
    const notices = await this.notice(m, id, input.userId, input.role, input.tripId, -points);
    return { id, notices };
  }

  /** Validates the decision under the same locks as the write, so a preview cannot drift from the real rule. */
  private async assessDeduction(m: EntityManager, adminId: string, input: DeductConductInput) {
    const [rule] = await m.query("SELECT * FROM conduct_rules WHERE code=$1 AND active AND role IN ('BOTH',$2) FOR SHARE", [input.code,input.role]);
    if (rule && rule.version !== (input.expectedVersion ?? 1))
      throw new ConflictException('Quy tắc đã thay đổi. Vui lòng tải lại trước khi xác nhận.');
    if (!rule || adminId === input.userId) throw new BadRequestException('Quy tắc hoặc tài khoản không hợp lệ.');
    if (input.occurredAt && (!Number.isFinite(input.occurredAt.getTime()) || input.occurredAt.getTime() > Date.now()))
      throw new BadRequestException('Thời điểm xảy ra không hợp lệ.');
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
    // Use the same instant for the monthly balance and the recorded decision.
    const [{ decidedAt }] = await m.query('SELECT clock_timestamp()::text AS "decidedAt"');
    const balance = await readMonthlyConductBalance(m, input.userId, input.role, decidedAt);
    const points = Math.min(rule.points, balance);
    if (!points) throw new ConflictException('Tài khoản đã hết điểm ở vai trò này.');
    return { rule, points, balance, decidedAt };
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
      messages: [{ recipientId, title: delta < 0 ? 'Quyết định trừ điểm tuân thủ' : 'Đã đảo quyết định trừ điểm tuân thủ',
        body: delta < 0
          ? `Trừ ${Math.abs(delta)} điểm ${roleLabel}. Xem chi tiết trong Tài khoản → Lịch sử vi phạm.`
          : `Đã đảo quyết định trừ điểm ${roleLabel}. Xem lịch sử và điểm hiện tại trong Tài khoản → Lịch sử vi phạm.` }] });
  }

  private reason(value: string) {
    const reason = value.trim();
    if (!reason || reason.length > 1000 || reason.includes('\0')) throw new BadRequestException('Cần nhập lý do hợp lệ từ 1 đến 1.000 ký tự.');
    return reason;
  }
}
