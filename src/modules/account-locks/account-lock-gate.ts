import { ForbiddenException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

export const ACCOUNT_LOCKED = 'ACCOUNT_LOCKED';
export const ACCOUNT_LOCK_REQUESTED = 'ACCOUNT_LOCK_REQUESTED';

const lockKey = (userId: string) => `account-lock:${userId}`;

/** Admin changes take the lock exclusively, so no trip or booking can slip in while they decide. */
export async function lockAccountState(manager: EntityManager, userId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [lockKey(userId)]);
}

/** Writers share the lock: a booking checks two accounts, and shared holders cannot deadlock each other. */
async function hasOpenLock(manager: EntityManager, userId: string): Promise<boolean> {
  await manager.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 0))', [lockKey(userId)]);
  const rows = await manager.query(
    "SELECT 1 FROM account_locks WHERE user_id = $1 AND state IN ('PENDING','LOCKED')",
    [userId],
  );
  return rows.length > 0;
}

function denied(message: string) {
  return Object.assign(new ForbiddenException(message), { code: ACCOUNT_LOCK_REQUESTED });
}

/** Blocks new trips and bookings by this account once a lock has been requested. */
export async function assertAccountOpen(manager: EntityManager, userId: string): Promise<void> {
  if (await hasOpenLock(manager, userId))
    throw denied('Tài khoản đang chờ khoá nên không thể tạo chuyến, nhận khách hoặc đặt chỗ mới.');
}

/** The passenger must not learn that the driver's account is about to be locked. */
export async function assertTripAcceptsPassengers(manager: EntityManager, driverId: string): Promise<void> {
  if (await hasOpenLock(manager, driverId)) throw denied('Chuyến này hiện không nhận thêm khách.');
}
