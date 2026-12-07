import { HideChatForParticipant1795161602000 } from '../../../core/database/migrations/1795161602000-HideChatForParticipant';
import { HandleConversationReports1795161637000 } from '../../../core/database/migrations/1795161637000-HandleConversationReports';
import { IncidentHandlingService } from '../../support/services/incident-handling.service';
import { ChatPushDeliveryService } from '../../notifications/services/chat-push-delivery.service';
import { AddChatPushDelivery1795075200000 } from '../../../core/database/migrations/1795075200000-AddChatPushDelivery';
import { closeEnrollmentChats } from './enrollment-chat-lifecycle';
import { AddEnrollmentChatSubject1794902403000 } from '../../../core/database/migrations/1794902403000-AddEnrollmentChatSubject';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CreateBookingChat1794902400000 } from '../../../core/database/migrations/1794902400000-CreateBookingChat';
import { CreateBookingIncidentReports1794902401000 } from '../../../core/database/migrations/1794902401000-CreateBookingIncidentReports';
import { CreateBookingIncidentEvidence1794902402000 } from '../../../core/database/migrations/1794902402000-CreateBookingIncidentEvidence';
import { BookingIncidentReportService } from '../../support/services/booking-incident-report.service';
import { ChatReportEvidenceReader } from './chat-report-evidence.reader';
import { closeBookingChat, openBookingChat } from './booking-chat-lifecycle';
import { ChatHistoryService } from './chat-history.service';
import { ChatMessageService } from './chat-message.service';

const port = Number(process.env.CHAT_LOCAL_PG_PORT);

(port ? describe : describe.skip)('booking chat with isolated local PostgreSQL', () => {
  const schema = `booking_chat_test_${randomUUID().replace(/-/g, '')}`;
  const driver = randomUUID();
  const passenger = randomUUID();
  const stranger = randomUUID();
  const trip = randomUUID();
  const booking = randomUUID();
  const enrolled = randomUUID();
  const pending = randomUUID();
  const template = randomUUID();
  let db: DataSource;

  beforeAll(async () => {
    db = await new DataSource({
      type: 'postgres',
      host: '127.0.0.1',
      port,
      username: 'postgres',
      password: 'routeshare-local-test',
      database: 'routeshare_test',
      extra: { options: `-c search_path=${schema},public`, connectionTimeoutMillis: 3000 },
    }).initialize();
    await db.query(`CREATE SCHEMA ${schema}`);
    await db.query(`
      CREATE TABLE users (id uuid PRIMARY KEY, full_name text NOT NULL, avatar_url text);
      CREATE TABLE trips (id uuid PRIMARY KEY, driver_id uuid NOT NULL REFERENCES users(id), departure_time timestamptz NOT NULL);
      CREATE TABLE bookings (
        id uuid PRIMARY KEY, trip_id uuid NOT NULL REFERENCES trips(id),
        passenger_id uuid NOT NULL REFERENCES users(id), planned_pickup_time timestamptz NOT NULL
      )
    `);
    const runner = db.createQueryRunner();
    try {
      await new CreateBookingChat1794902400000().up(runner);
      await new HideChatForParticipant1795161602000().up(runner);
      await new CreateBookingIncidentReports1794902401000().up(runner);
      await new HandleConversationReports1795161637000().up(runner);
      await new CreateBookingIncidentEvidence1794902402000().up(runner);
    } finally {
      await runner.release();
    }
    await db.query("INSERT INTO users VALUES ($1,'Tài xế'),($2,'Khách'),($3,'Người ngoài')", [driver, passenger, stranger]);
    await db.query('INSERT INTO trips VALUES ($1,$2,now())', [trip, driver]);
    await db.query('INSERT INTO bookings VALUES ($1,$2,$3,now())', [booking, trip, passenger]);
    await db.query(`CREATE TABLE recurring_trip_templates (id uuid PRIMARY KEY, owner_id uuid NOT NULL);
      CREATE TABLE recurring_trip_enrollments (
        id uuid PRIMARY KEY, template_id uuid NOT NULL, passenger_id uuid NOT NULL,
        approved_scope jsonb, approved_at timestamptz, stopped_at timestamptz
      )`);
    await db.query('INSERT INTO recurring_trip_templates VALUES ($1, $2)', [template, driver]);
    await db.query(`INSERT INTO recurring_trip_enrollments VALUES
      ($1, $3, $4, '{"weekdays":[1,3]}', now(), NULL), ($2, $3, $4, NULL, NULL, NULL)`,
      [enrolled, pending, template, passenger]);
    const enrollmentRunner = db.createQueryRunner();
    try {
      await new AddEnrollmentChatSubject1794902403000().up(enrollmentRunner);
    } finally {
      await enrollmentRunner.release();
    }
    await db.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto;
      CREATE TABLE user_push_tokens(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,token text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
      CREATE TABLE notifications(id uuid PRIMARY KEY,event_id uuid,recipient_id uuid,notification_type text);
      CREATE TABLE notification_push_outbox(notification_id uuid REFERENCES notifications(id) ON DELETE CASCADE,state text,expires_at timestamptz,created_at timestamptz,devices_snapshotted boolean);
      CREATE TABLE notification_push_devices(notification_id uuid,token_id uuid,attempts int,state text);
      CREATE TABLE notification_push_replays(notification_id uuid);
    `);
    const pushRunner = db.createQueryRunner();
    try { await new AddChatPushDelivery1795075200000().up(pushRunner); }
    finally { await pushRunner.release(); }
    await db.query("INSERT INTO user_push_tokens(user_id,token) VALUES($1,'test-token')", [passenger]);

  });

  afterAll(async () => {
    if (!db?.isInitialized) return;
    try {
      await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await db.destroy();
    }
  });

  it('persists one send, applies read and send cutoffs, and preserves selected evidence independently', async () => {
    await db.transaction(manager => openBookingChat(manager, booking, new Date(), 30));
    const history = new ChatHistoryService(db, {} as never);
    const messages = new ChatMessageService(
      db,
      { getAppSettings: async () => ({ chatMessageRetentionDays: 30 }) } as never,
      new ChatPushDeliveryService(db, { enqueueChat: jest.fn() } as never, {} as never),
      { notify: jest.fn() } as never,
    );
    const reports = new BookingIncidentReportService(db, new ChatReportEvidenceReader(db));
    const page = await history.list(driver, booking, 20);
    expect(page.canSend).toBe(true);
    await expect(history.list(stranger, booking, 20)).rejects.toThrow('Không tìm thấy cuộc trò chuyện.');
    const key = randomUUID();
    const first = await messages.send(driver, page.conversationId, key, 'Tôi ở cổng B');
    const retry = await messages.send(driver, page.conversationId, key, 'Tôi ở cổng B');
    expect((await db.query('SELECT count(*)::int AS count FROM notifications'))[0].count).toBe(0);
    expect((await db.query('SELECT count(*)::int AS count FROM chat_push_deliveries WHERE message_id=$1',[first.id]))[0].count).toBe(1);
    const [deliveryRow] = await db.query('SELECT id FROM chat_push_deliveries WHERE message_id=$1',[first.id]);
    const provider = { sendToTokens: jest.fn(async (..._args: unknown[]) => [{ status: 'success' }]) };
    const worker = new ChatPushDeliveryService(db, { enqueueChat: jest.fn() } as never, provider as never);
    await worker.deliver(deliveryRow.id);
    expect(provider.sendToTokens.mock.calls[0]).toEqual([
      ['test-token'],
      expect.objectContaining({ data: expect.objectContaining({ messageId: first.id, recipientId: passenger, bookingId: booking }) }),
    ]);
    expect((await db.query('SELECT state FROM chat_push_deliveries WHERE id=$1',[deliveryRow.id]))[0].state).toBe('ACCEPTED');


    expect(retry.id).toBe(first.id);
    const beforeRead = await history.list(passenger, booking, 20, undefined, page.messages[0].position);
    expect(beforeRead.messages.map(message => message.id)).toEqual([first.id]);
    expect(beforeRead.unreadCount).toBe(1);
    await messages.markRead(passenger, page.conversationId, first.id);
    expect((await history.list(passenger, booking, 20)).unreadCount).toBe(0);

    const failedKey = randomUUID();
    const pushWriter = new ChatPushDeliveryService(db, {} as never, {} as never);
    const failingWriter = new ChatMessageService(
      db,
      { getAppSettings: async () => ({ chatMessageRetentionDays: 30 }) } as never,
      { persist: async (manager, messageId, recipientId) => {
        await pushWriter.persist(manager, messageId, recipientId);
        throw new Error('intent failure');
      } } as never,
      { notify: jest.fn() } as never,
    );
    await expect(failingWriter.send(driver,page.conversationId,failedKey,'Rollback')).rejects.toThrow('intent failure');
    expect((await db.query('SELECT count(*)::int AS count FROM booking_chat_messages WHERE client_request_id=$1',[failedKey]))[0].count).toBe(0);
    expect((await db.query('SELECT count(*)::int AS count FROM chat_push_deliveries'))[0].count).toBe(1);

    await db.transaction(manager => closeBookingChat(manager, booking, new Date(), 'IMMEDIATE'));
    expect((await history.list(passenger, booking, 20)).canSend).toBe(false);
    await expect(messages.send(passenger, page.conversationId, randomUUID(), 'Đã đến')).rejects.toThrow('Cuộc trò chuyện đã đóng.');

    const report = await reports.submit(passenger, booking, randomUUID(), 'Cần kiểm tra điểm đón');
    await new IncidentHandlingService(db, {} as never).claim(stranger, report.id);
    await expect(reports.saveEvidence(report.id, [first.id], passenger)).resolves.toBe(0);
    await expect(reports.saveEvidence(report.id, [first.id], stranger)).resolves.toBe(1);
    await expect(reports.saveEvidence(report.id, [first.id], stranger)).resolves.toBe(0);
    await db.query('DELETE FROM booking_chat_messages WHERE id = $1', [first.id]);
    expect((await reports.detail(report.id)).savedEvidence.map(message => message.id)).toEqual([first.id]);
    await db.query("UPDATE booking_incident_evidence SET expires_at = now() - interval '1 second' WHERE report_id = $1", [report.id]);
    expect((await reports.detail(report.id)).savedEvidence).toEqual([]);
  });

  it('adds a separate subject for approved enrollments without changing dated chat', async () => {
    const rows = await db.query('SELECT booking_id, enrollment_id FROM booking_chat_conversations');
    expect(rows).toEqual(expect.arrayContaining([
      { booking_id: booking, enrollment_id: null },
      { booking_id: null, enrollment_id: enrolled },
    ]));
    expect(rows).toHaveLength(2);
    const history = new ChatHistoryService(db, {} as never);
    await expect(history.listEnrollment(driver, enrolled, 20)).resolves.toMatchObject({
      canSend: true, approvedWeekdays: [1, 3],
    });
    await expect(history.listEnrollment(stranger, enrolled, 20)).rejects.toThrow('Không tìm thấy cuộc trò chuyện.');
    const page = await history.listEnrollment(passenger, enrolled, 20);
    const messages = new ChatMessageService(
      db,
      { getAppSettings: async () => ({ chatMessageRetentionDays: 30 }) } as never,
      new ChatPushDeliveryService(db, { enqueueChat: jest.fn() } as never, {} as never),
      { notify: jest.fn() } as never,
    );
    const sent = await messages.send(passenger, page.conversationId, randomUUID(), 'Hẹn thứ Tư');
    expect((await history.listEnrollment(driver, enrolled, 20)).unreadCount).toBe(1);
    await db.transaction(manager => closeEnrollmentChats(manager, [enrolled], new Date()));
    expect((await history.listEnrollment(driver, enrolled, 20)).canSend).toBe(false);
    await expect(messages.send(driver, page.conversationId, randomUUID(), 'Đã nhận'))
      .rejects.toThrow('Cuộc trò chuyện đã đóng.');
    const reports = new BookingIncidentReportService(db, new ChatReportEvidenceReader(db));
    const report = await reports.submitEnrollment(driver, enrolled, randomUUID(), 'Cần kiểm tra lịch');
    expect(report).toMatchObject({ bookingId: null, enrollmentId: enrolled });
    await new IncidentHandlingService(db, {} as never).claim(stranger, report.id);
    await expect(reports.saveEvidence(report.id, [sent.id], passenger)).resolves.toBe(0);
    await expect(reports.saveEvidence(report.id, [sent.id], stranger)).resolves.toBe(1);
    expect((await reports.detail(report.id)).savedEvidence.map(message => message.id)).toEqual([sent.id]);
    await expect(db.query('INSERT INTO booking_chat_conversations (booking_id, enrollment_id) VALUES ($1, $2)', [booking, pending]))
      .rejects.toMatchObject({ code: '23514' });
  });
});
