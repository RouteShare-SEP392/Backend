import { DataSource } from 'typeorm';
import { localDatabase } from './local-fixture';
import { fixtureEvent } from './test-events';
import { BookingNotificationService } from '../../src/modules/notifications/services/booking-notification.service';
import { NotificationInbox } from '../../src/modules/notifications/services/notification-inbox.service';
describe('durable booking inbox', () => {
    let db: DataSource;
    beforeAll(async () => { db = await localDatabase(); });
    afterAll(async () => { await db?.destroy(); });
    it('deduplicates concurrent events and creates a durable push request', async () => {
        const e = fixtureEvent();
        const svc = new BookingNotificationService(db);
        await Promise.all([svc.handle(e), svc.handle(e)]);
        const rows = await db.query('SELECT * FROM notifications WHERE event_id=$1', [e.eventId]);
        expect(rows).toHaveLength(1);
        expect(rows[0].recipient_id).toBe(e.payload.passengerId);
        expect(await db.query('SELECT * FROM outbox_events')).toHaveLength(1);
        expect(await db.query('SELECT * FROM message_receipts')).toHaveLength(1);
        const inbox = new NotificationInbox(db);
        await expect(inbox.markRead(e.payload.driverId, rows[0].id)).rejects.toThrow();
        const first = await inbox.markRead(e.payload.passengerId, rows[0].id);
        const again = await inbox.markRead(e.payload.passengerId, rows[0].id);
        expect(again.readAt).toEqual(first.readAt);
        expect((await inbox.list(e.payload.passengerId, 10)).items).toHaveLength(1);
        expect((await inbox.list(e.payload.driverId, 10)).items).toHaveLength(0);
    });
    it.each(['booking.requested', 'booking.rejected', 'booking.cancelled', 'booking.expired'])('routes %s to the correct owner', async (name) => {
        const e = fixtureEvent(name);
        await new BookingNotificationService(db).handle(e);
        const [n] = await db.query('SELECT * FROM notifications WHERE event_id=$1', [e.eventId]);
        expect(n.recipient_id).toBe(name === 'booking.requested' ? e.payload.driverId : e.payload.passengerId);
    });
    it('does not lose notifications with PostgreSQL microsecond timestamps at page boundaries', async () => {
        const a = fixtureEvent(), b = fixtureEvent();
        b.payload.passengerId = a.payload.passengerId;
        const svc = new BookingNotificationService(db);
        await svc.handle(a);
        await svc.handle(b);
        await db.query("UPDATE notifications SET created_at='2026-10-19T00:00:00.123456Z' WHERE event_id=$1", [a.eventId]);
        await db.query("UPDATE notifications SET created_at='2026-10-19T00:00:00.123455Z' WHERE event_id=$1", [b.eventId]);
        const inbox = new NotificationInbox(db), page = await inbox.list(a.payload.passengerId, 1);
        expect(page.hasNextPage).toBe(true);
        expect((await inbox.list(a.payload.passengerId, 1, page.endCursor)).items).toHaveLength(1);
    });
    it('rolls back receipt and inbox if durable push request creation fails', async () => {
        const e = fixtureEvent();
        await db.query("ALTER TABLE outbox_events ADD CONSTRAINT reject_push_test CHECK(event_name <> 'notification.push_requested') NOT VALID");
        try {
            await expect(new BookingNotificationService(db).handle(e)).rejects.toThrow();
            expect(await db.query('SELECT * FROM notifications WHERE event_id=$1', [e.eventId])).toHaveLength(0);
            expect(await db.query('SELECT * FROM message_receipts WHERE event_id=$1', [e.eventId])).toHaveLength(0);
        }
        finally {
            await db.query('ALTER TABLE outbox_events DROP CONSTRAINT reject_push_test');
        }
        await new BookingNotificationService(db).handle(e);
        expect(await db.query('SELECT * FROM notifications WHERE event_id=$1', [e.eventId])).toHaveLength(1);
    });
});
