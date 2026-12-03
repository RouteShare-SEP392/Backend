import { ForbiddenException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { conductBalance, ConductRole } from './conduct-policy';

export const CONDUCT_POINTS_EXHAUSTED = 'CONDUCT_POINTS_EXHAUSTED';

export async function lockConduct(manager: EntityManager, userId: string, role: ConductRole) {
  await manager.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`conduct:${role}:${userId}`]);
}

export async function assertConductAllowed(manager: EntityManager, userId: string, role: ConductRole) {
  await lockConduct(manager, userId, role);
  if (await readMonthlyConductBalance(manager, userId, role) === 0) {
    throw Object.assign(new ForbiddenException(role === 'PASSENGER'
      ? 'Bạn đã hết điểm tuân thủ hành khách và chưa thể đặt chuyến mới. Xem Lịch sử vi phạm.'
      : 'Bạn đã hết điểm tuân thủ tài xế và chưa thể đăng chuyến mới. Xem Lịch sử vi phạm.'), { code: CONDUCT_POINTS_EXHAUSTED });
  }
}

export async function readMonthlyConductBalance(manager: EntityManager, userId: string, role: ConductRole, asOf?: Date | string) {
  const [row] = await manager.query(`WITH period AS (
    SELECT date_trunc('month', instant AT TIME ZONE 'Asia/Ho_Chi_Minh') AS start_local, instant
    FROM (SELECT COALESCE($3::timestamptz, statement_timestamp()) AS instant) AS reference_time
  )
  SELECT COALESCE(SUM(decision.delta), 0)::int AS delta
  FROM conduct_decisions decision
  CROSS JOIN period
  LEFT JOIN conduct_decisions original ON original.id = decision.reverses
  WHERE decision.user_id = $1 AND decision.role = $2
    AND decision.created_at >= (period.start_local AT TIME ZONE 'Asia/Ho_Chi_Minh')
    AND decision.created_at <= period.instant
    AND (decision.reverses IS NULL OR original.created_at >= (period.start_local AT TIME ZONE 'Asia/Ho_Chi_Minh'))`,
  [userId, role, asOf ?? null]);
  return conductBalance(row.delta);
}
