import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CreatedNotification, NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';
import { lifecycleNotificationId } from '../../notifications/utils/lifecycle-notification-id';
import { UserRole } from '../../users/enums/user-role.enum';
import { UserStatus } from '../../users/enums/user-status.enum';
import { lockAccountState } from '../account-lock-gate';
import {
  AccountLock, AccountLockObligations, AccountLockState, EndAccountLockInput, MyAccountLock, RequestAccountLockInput,
} from '../dto/account-lock.dto';

/** A finished trip keeps the account usable this long so cash and transfers can still be confirmed. */
export const PAYMENT_SETTLEMENT_HOURS = 24;

const LOCK_VIEW = `SELECT l.id, l.state, l.reason, l.requested_at AS "requestedAt", l.locked_at AS "lockedAt",
  l.ended_at AS "endedAt", l.end_reason AS "endReason",
  requester.full_name AS "requestedByName", ender.full_name AS "endedByName"
  FROM account_locks l
  LEFT JOIN users requester ON requester.id = l.requested_by
  LEFT JOIN users ender ON ender.id = l.ended_by`;

interface LockChange { id: string; notices: CreatedNotification[] }

@Injectable()
export class AccountLockService {
  constructor(private readonly db: DataSource, private readonly delivery: NotificationDeliveryService) {}

  history(userId: string): Promise<AccountLock[]> {
    return this.db.query(`${LOCK_VIEW} WHERE l.user_id = $1 ORDER BY l.requested_at DESC, l.id DESC LIMIT 50`, [userId]);
  }

  async mine(userId: string): Promise<MyAccountLock | null> {
    const [lock] = await this.db.query(
      `SELECT id, state, reason, requested_at AS "requestedAt", locked_at AS "lockedAt"
       FROM account_locks WHERE user_id = $1 AND state IN ('PENDING','LOCKED')`, [userId]);
    return lock ?? null;
  }

  obligations(userId: string): Promise<AccountLockObligations> {
    return this.readObligations(this.db.manager, userId);
  }

  async request(adminId: string, input: RequestAccountLockInput): Promise<AccountLock> {
    const reason = this.reason(input.reason);
    return this.commit(async (manager) => {
      await lockAccountState(manager, input.userId);
      const [user] = await manager.query('SELECT role, status FROM users WHERE id = $1', [input.userId]);
      if (!user) throw new NotFoundException('Không tìm thấy người dùng.');
      if (user.role === UserRole.ADMIN) throw new BadRequestException('Không thể khoá tài khoản quản trị viên.');
      const open = await manager.query(
        "SELECT 1 FROM account_locks WHERE user_id = $1 AND state IN ('PENDING','LOCKED')", [input.userId]);
      if (open.length || user.status !== UserStatus.ACTIVE)
        throw new ConflictException('Trạng thái tài khoản đã thay đổi. Vui lòng tải lại.');

      const [{ id }] = await manager.query(
        `INSERT INTO account_locks(user_id, state, reason, requested_by) VALUES ($1, 'PENDING', $2, $3) RETURNING id`,
        [input.userId, reason, adminId]);
      if (!this.isClear(await this.readObligations(manager, input.userId)))
        return { id, notices: await this.notify(manager, id, input.userId, AccountLockState.PENDING, reason) };
      return { id, notices: await this.lock(manager, id, input.userId, reason) };
    });
  }

  async end(adminId: string, input: EndAccountLockInput): Promise<AccountLock> {
    const reason = this.reason(input.reason);
    return this.commit(async (manager) => {
      const [found] = await manager.query('SELECT user_id FROM account_locks WHERE id = $1', [input.lockId]);
      if (!found) throw new NotFoundException('Không tìm thấy lệnh khoá.');
      await lockAccountState(manager, found.user_id);
      const [lock] = await manager.query('SELECT state FROM account_locks WHERE id = $1', [input.lockId]);
      if (lock.state !== AccountLockState.PENDING && lock.state !== AccountLockState.LOCKED)
        throw new ConflictException('Lệnh khoá đã kết thúc. Vui lòng tải lại.');
      const next = lock.state === AccountLockState.PENDING ? AccountLockState.CANCELLED : AccountLockState.UNLOCKED;
      await manager.query(
        `UPDATE account_locks SET state = $2, ended_by = $3, ended_at = clock_timestamp(), end_reason = $4 WHERE id = $1`,
        [input.lockId, next, adminId, reason]);
      if (next === AccountLockState.UNLOCKED)
        await manager.query('UPDATE users SET status = $2, updated_at = now() WHERE id = $1', [found.user_id, UserStatus.ACTIVE]);
      return { id: input.lockId, notices: await this.notify(manager, input.lockId, found.user_id, next, reason) };
    });
  }

  /** Locks every waiting account whose last trip, booking and payment are done. */
  async settle(): Promise<number> {
    const waiting: { id: string; userId: string }[] = await this.db.query(
      `SELECT id, user_id AS "userId" FROM account_locks WHERE state = 'PENDING' ORDER BY requested_at`);
    let locked = 0;
    for (const { id, userId } of waiting) {
      const notices = await this.db.transaction(async (manager) => {
        await lockAccountState(manager, userId);
        const [lock] = await manager.query('SELECT state, reason FROM account_locks WHERE id = $1', [id]);
        if (lock.state !== AccountLockState.PENDING) return null;
        if (!this.isClear(await this.readObligations(manager, userId))) return null;
        return this.lock(manager, id, userId, lock.reason);
      });
      if (!notices) continue;
      locked += 1;
      await this.push(notices);
    }
    return locked;
  }

  private async lock(manager: EntityManager, id: string, userId: string, reason: string) {
    await manager.query("UPDATE account_locks SET state = 'LOCKED', locked_at = clock_timestamp() WHERE id = $1", [id]);
    await manager.query('UPDATE users SET status = $2, updated_at = now() WHERE id = $1', [userId, UserStatus.SUSPENDED]);
    return this.notify(manager, id, userId, AccountLockState.LOCKED, reason);
  }

  private async readObligations(manager: EntityManager, userId: string): Promise<AccountLockObligations> {
    const [row] = await manager.query(`SELECT
      (SELECT count(*)::int FROM trips WHERE driver_id = $1 AND status IN ('PUBLISHED','IN_PROGRESS')) AS "driverTrips",
      (SELECT count(*)::int FROM bookings b JOIN trips t ON t.id = b.trip_id
        WHERE t.driver_id = $1 AND t.status IN ('PUBLISHED','IN_PROGRESS') AND b.status = 'CONFIRMED') AS "driverTripBookings",
      (SELECT count(*)::int FROM bookings b JOIN trips t ON t.id = b.trip_id
        WHERE b.passenger_id = $1 AND b.status IN ('PENDING','CONFIRMED')
          AND t.status IN ('PUBLISHED','IN_PROGRESS')) AS "passengerBookings",
      (SELECT count(*)::int FROM bookings b JOIN trips t ON t.id = b.trip_id
        WHERE (b.passenger_id = $1 OR t.driver_id = $1) AND b.fare_status = 'FINALIZED' AND b.total_amount > 0
          AND b.no_payment_reason IS NULL AND b.receipt_confirmed_at IS NULL AND b.unpaid_reported_at IS NULL
          AND b.completed_at > clock_timestamp() - $2 * interval '1 hour') AS "unsettledPayments"`,
      [userId, PAYMENT_SETTLEMENT_HOURS]);
    return row;
  }

  private isClear(work: AccountLockObligations): boolean {
    return work.driverTrips + work.passengerBookings + work.unsettledPayments === 0;
  }

  private notify(manager: EntityManager, id: string, recipientId: string, state: AccountLockState, reason: string) {
    const [title, body] = {
      [AccountLockState.PENDING]: ['Tài khoản đang chờ khoá',
        `Lý do: ${reason} Bạn vẫn đi nốt các chuyến hiện có nhưng không thể tạo chuyến hoặc đặt chỗ mới.`],
      [AccountLockState.LOCKED]: ['Tài khoản đã bị khoá', `Lý do: ${reason} Bạn vẫn có thể rút tiền trong ví.`],
      [AccountLockState.CANCELLED]: ['Đã huỷ lệnh khoá tài khoản', 'Bạn có thể tạo chuyến và đặt chỗ như bình thường.'],
      [AccountLockState.UNLOCKED]: ['Tài khoản đã được mở khoá', 'Bạn có thể sử dụng RouteShare như bình thường.'],
    }[state];
    const type = `account.lock.${state.toLowerCase()}`;
    return this.delivery.persist(manager, {
      eventId: lifecycleNotificationId(type, id), type, accountLockId: id, aggregateVersion: 1,
      messages: [{ recipientId, title, body }],
    });
  }

  private async commit(change: (manager: EntityManager) => Promise<LockChange>): Promise<AccountLock> {
    const { id, notices } = await this.db.transaction(change);
    await this.push(notices);
    const [lock] = await this.db.query(`${LOCK_VIEW} WHERE l.id = $1`, [id]);
    return lock;
  }

  private async push(notices: CreatedNotification[]): Promise<void> {
    await this.delivery.enqueueCreated(notices).catch(() => {
      // The persisted push outbox retries delivery independently of the decision.
    });
  }

  private reason(value: string): string {
    const reason = value.trim();
    if (reason.length < 5 || reason.includes('\0')) throw new BadRequestException('Cần nhập lý do ít nhất 5 ký tự.');
    return /[.!?]$/.test(reason) || reason.length === 500 ? reason : `${reason}.`;
  }
}
