import { MigrationInterface, QueryRunner } from 'typeorm';

export class RetireNotificationOutbox1792713600000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    const [pending] = await r.query(`SELECT count(*)::int AS total FROM notification_outbox
      WHERE processed_at IS NULL`);
    if (Number(pending.total) > 0)
      throw new Error(`${pending.total} thông báo cũ chưa được xử lý; hãy chạy worker cũ trước khi chuyển sang BullMQ.`);
    await r.query('DROP TABLE notification_outbox');
  }

  async down(): Promise<void> {
    throw new Error('Không thể khôi phục các bản ghi notification_outbox đã xóa tự động.');
  }
}
