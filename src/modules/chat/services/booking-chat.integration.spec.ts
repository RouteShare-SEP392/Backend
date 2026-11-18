import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CreateBookingChat1794902400000 } from '../../../core/database/migrations/1794902400000-CreateBookingChat';
import { CreateBookingIncidentReports1794902401000 } from '../../../core/database/migrations/1794902401000-CreateBookingIncidentReports';
import { CreateBookingIncidentEvidence1794902402000 } from '../../../core/database/migrations/1794902402000-CreateBookingIncidentEvidence';
import { BookingIncidentReportService } from './booking-incident-report.service';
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
      CREATE TABLE users (id uuid PRIMARY KEY, full_name text NOT NULL);
      CREATE TABLE trips (id uuid PRIMARY KEY, driver_id uuid NOT NULL REFERENCES users(id), departure_time timestamptz NOT NULL);
      CREATE TABLE bookings (
        id uuid PRIMARY KEY, trip_id uuid NOT NULL REFERENCES trips(id),
        passenger_id uuid NOT NULL REFERENCES users(id), planned_pickup_time timestamptz NOT NULL
      )
    `);
    const runner = db.createQueryRunner();
    try {
      await new CreateBookingChat1794902400000().up(runner);
      await new CreateBookingIncidentReports1794902401000().up(runner);
      await new CreateBookingIncidentEvidence1794902402000().up(runner);
    } finally {
      await runner.release();
    }
    await db.query("INSERT INTO users VALUES ($1,'Tài xế'),($2,'Khách'),($3,'Người ngoài')", [driver, passenger, stranger]);
    await db.query('INSERT INTO trips VALUES ($1,$2,now())', [trip, driver]);
    await db.query('INSERT INTO bookings VALUES ($1,$2,$3,now())', [booking, trip, passenger]);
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
    const history = new ChatHistoryService(db);
    const messages = new ChatMessageService(
      db,
      { getAppSettings: async () => ({ chatMessageRetentionDays: 30 }) } as never,
      { persist: async () => [] } as never,
      { notify: jest.fn() } as never,
    );
    const reports = new BookingIncidentReportService(db);
    const page = await history.list(driver, booking, 20);
    expect(page.canSend).toBe(true);
    await expect(history.list(stranger, booking, 20)).rejects.toThrow('Không tìm thấy cuộc trò chuyện.');
    const key = randomUUID();
    const first = await messages.send(driver, page.conversationId, key, 'Tôi ở cổng B');
    const retry = await messages.send(driver, page.conversationId, key, 'Tôi ở cổng B');
    expect(retry.id).toBe(first.id);
    const beforeRead = await history.list(passenger, booking, 20, undefined, page.messages[0].position);
    expect(beforeRead.messages.map(message => message.id)).toEqual([first.id]);
    expect(beforeRead.unreadCount).toBe(1);
    await messages.markRead(passenger, page.conversationId, first.id);
    expect((await history.list(passenger, booking, 20)).unreadCount).toBe(0);

    await db.transaction(manager => closeBookingChat(manager, booking, new Date(), 'IMMEDIATE'));
    expect((await history.list(passenger, booking, 20)).canSend).toBe(false);
    await expect(messages.send(passenger, page.conversationId, randomUUID(), 'Đã đến')).rejects.toThrow('Cuộc trò chuyện đã đóng.');

    const report = await reports.submit(passenger, booking, randomUUID(), 'Cần kiểm tra điểm đón');
    await expect(reports.saveEvidence(report.id, [first.id])).resolves.toBe(1);
    await expect(reports.saveEvidence(report.id, [first.id])).resolves.toBe(0);
    await db.query('DELETE FROM booking_chat_messages WHERE id = $1', [first.id]);
    expect((await reports.detail(report.id)).savedEvidence.map(message => message.id)).toEqual([first.id]);
    await db.query("UPDATE booking_incident_evidence SET expires_at = now() - interval '1 second' WHERE report_id = $1", [report.id]);
    expect((await reports.detail(report.id)).savedEvidence).toEqual([]);
  });
});
