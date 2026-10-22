import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTripNotifications1792800000000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`ALTER TABLE notifications ALTER COLUMN booking_id DROP NOT NULL;
      ALTER TABLE notifications ADD COLUMN trip_id uuid REFERENCES trips(id);
      ALTER TABLE notifications ADD CONSTRAINT notifications_subject_check
        CHECK ((booking_id IS NOT NULL) <> (trip_id IS NOT NULL));`);
  }

  async down(r: QueryRunner): Promise<void> {
    const [tripRows] = await r.query('SELECT EXISTS(SELECT 1 FROM notifications WHERE trip_id IS NOT NULL) AS exists');
    if (tripRows.exists) throw new Error('Còn thông báo chuyến đi; không thể hoàn tác schema mà không mất dữ liệu.');
    await r.query(`ALTER TABLE notifications DROP CONSTRAINT notifications_subject_check;
      ALTER TABLE notifications DROP COLUMN trip_id;
      ALTER TABLE notifications ALTER COLUMN booking_id SET NOT NULL;`);
  }
}
