import { ForbiddenException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { conductBalance, ConductRole } from './conduct-policy';

export const CONDUCT_POINTS_EXHAUSTED = 'CONDUCT_POINTS_EXHAUSTED';

export async function lockConduct(manager: EntityManager, userId: string, role: ConductRole) {
  await manager.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`conduct:${role}:${userId}`]);
}

export async function assertConductAllowed(manager: EntityManager, userId: string, role: ConductRole) {
  await lockConduct(manager, userId, role);
  const [row] = await manager.query('SELECT COALESCE(SUM(delta),0)::int AS delta FROM conduct_decisions WHERE user_id=$1 AND role=$2', [userId, role]);
  if (conductBalance(row.delta) === 0) {
    throw Object.assign(new ForbiddenException(role === 'PASSENGER'
      ? 'Bạn đã hết điểm tuân thủ hành khách và chưa thể đặt chuyến mới. Xem Lịch sử vi phạm.'
      : 'Bạn đã hết điểm tuân thủ tài xế và chưa thể đăng chuyến mới. Xem Lịch sử vi phạm.'), { code: CONDUCT_POINTS_EXHAUSTED });
  }
}
