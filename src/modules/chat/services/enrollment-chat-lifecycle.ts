import type { EntityManager } from 'typeorm';

export async function openEnrollmentChat(manager: EntityManager, enrollmentId: string, approvedAt: Date): Promise<void> {
  await manager.query(
    `INSERT INTO booking_chat_conversations (enrollment_id, created_at)
     VALUES ($1, $2)
     ON CONFLICT (enrollment_id) DO NOTHING`,
    [enrollmentId, approvedAt],
  );
}

export async function closeEnrollmentChats(manager: EntityManager, enrollmentIds: string[], stoppedAt: Date): Promise<void> {
  if (!enrollmentIds.length) return;
  await manager.query(
    `UPDATE booking_chat_conversations SET send_cutoff_at = $2
     WHERE enrollment_id = ANY($1::uuid[]) AND send_cutoff_at IS NULL`,
    [enrollmentIds, stoppedAt],
  );
}
