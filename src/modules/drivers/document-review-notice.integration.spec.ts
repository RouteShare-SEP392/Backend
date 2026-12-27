import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AddDocumentReviewNotificationSubject1795161646000 as Migration } from '../../core/database/migrations/1795161646000-AddDocumentReviewNotificationSubject';
import { NotificationDeliveryService } from '../notifications/services/notification-delivery.service';
import { vehicleDocumentNotice } from './document-review-notice';

// Needs a disposable PostgreSQL: the suite creates its own schema and drops it afterwards.
const port = Number(process.env.ROUTESHARE_WORK_QUEUE_TEST_PORT);
(port ? describe : describe.skip)('document review notification storage', () => {
  const schema = `document_notice_${randomUUID().replace(/-/g, '')}`;
  const connection = { type: 'postgres' as const, host: '127.0.0.1', port, username: 'queue_test', database: 'postgres' };
  const setup = new DataSource(connection);
  const db = new DataSource({ ...connection, extra: { options: `-c search_path=${schema}` } });
  const owner = { id: randomUUID(), userId: randomUUID() }, wallet = randomUUID();

  beforeAll(async () => {
    await setup.initialize();
    await setup.query(`CREATE SCHEMA ${schema}`);
    await db.initialize();
    await db.query(`CREATE TABLE driver_profiles(id uuid PRIMARY KEY);
      CREATE TABLE notifications(id uuid PRIMARY KEY,event_id uuid,recipient_id uuid,notification_type text,booking_id uuid,trip_id uuid,
        aggregate_version int,title text,body text,recurring_template_id uuid,recurring_enrollment_id uuid,recurring_management_id uuid,
        support_case_id uuid,wallet_owner_id uuid,account_lock_id uuid,UNIQUE(event_id,recipient_id,notification_type),
        CONSTRAINT notifications_subject_check CHECK(num_nonnulls(booking_id,wallet_owner_id,account_lock_id)=1));
      CREATE TABLE notification_push_outbox(notification_id uuid PRIMARY KEY,expires_at timestamptz);
      CREATE TABLE recurring_publication_reminder_expiries(notification_id uuid PRIMARY KEY,expires_at timestamptz)`);
    await db.query('INSERT INTO driver_profiles VALUES($1)', [owner.id]);
    await db.query('INSERT INTO notifications(id,recipient_id,wallet_owner_id) VALUES($1,$1,$1)', [wallet]);
    const runner = db.createQueryRunner();
    try { await new Migration().up(runner); } finally { await runner.release(); }
  });
  afterAll(async () => {
    if (db.isInitialized) await db.destroy();
    if (setup.isInitialized) { await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await setup.destroy(); }
  });

  it('keeps earlier notices, stores the new subject and queues one push', async () => {
    const delivery = new NotificationDeliveryService({} as never);
    const [created] = await db.transaction((manager) => delivery.persist(manager, vehicleDocumentNotice(owner, '51A12345', 'Ảnh mờ')));
    const rows = await db.query('SELECT id,recipient_id,driver_profile_id FROM notifications ORDER BY id=$1', [created.id]);
    expect(rows).toEqual([{ id: wallet, recipient_id: wallet, driver_profile_id: null },
      { id: created.id, recipient_id: owner.userId, driver_profile_id: owner.id }]);
    expect(await db.query('SELECT notification_id FROM notification_push_outbox')).toEqual([{ notification_id: created.id }]);
  });

  it('still refuses a notice without a subject', async () => {
    await expect(db.query('INSERT INTO notifications(id,recipient_id) VALUES($1,$1)', [randomUUID()])).rejects.toThrow('notifications_subject_check');
  });
});
