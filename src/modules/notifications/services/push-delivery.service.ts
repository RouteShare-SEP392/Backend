import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { parseEnvelope } from '../../../core/messaging/contracts/event-envelope';
import { PermanentMessageError } from '../../../core/messaging/contracts/event-envelope';
export interface PushTokenResult {
    token: string;
    status: 'success' | 'invalid' | 'transient';
}
export interface PushGateway {
    sendToTokens(tokens: string[], payload: {
        title: string;
        body: string;
        data: Record<string, string>;
    }): Promise<PushTokenResult[]>;
}
export class PushDeliveryService {
    constructor(private readonly db: DataSource, private readonly gateway: PushGateway) { }
    async handle(input: unknown): Promise<void> {
        const e = parseEnvelope(input), id = e.payload.notificationId;
        if (e.eventName !== 'notification.push_requested' || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) || Object.keys(e.payload).length !== 1)
            throw new PermanentMessageError('Yêu cầu push không hợp lệ.');
        const owner = randomUUID();
        const notification = await this.db.transaction(async (m) => {
            const [n] = await m.query('SELECT * FROM notifications WHERE id=$1', [id]);
            if (!n)
                throw new PermanentMessageError('Không tìm thấy thông báo.');
            await m.query('INSERT INTO push_requests(event_id,notification_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [e.eventId, id]);
            const [rows] = await m.query(`UPDATE push_requests SET lease_owner=$2,lease_until=clock_timestamp()+interval '2 minutes'
        WHERE event_id=$1 AND completed_at IS NULL AND (lease_until IS NULL OR lease_until<clock_timestamp()) RETURNING *`, [e.eventId, owner]);
            if (!rows.length) {
                const [current] = await m.query('SELECT completed_at FROM push_requests WHERE event_id=$1', [e.eventId]);
                if (current.completed_at)
                    return null;
                throw new Error('Yêu cầu push đang được xử lý.');
            }
            if (!rows[0].targets_initialized) {
                const tokens = await m.query('SELECT id FROM user_push_tokens WHERE user_id=$1 ORDER BY id', [n.recipient_id]);
                for (const t of tokens)
                    await m.query('INSERT INTO push_deliveries(id,notification_id,device_token_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [randomUUID(), id, t.id]);
                await m.query('UPDATE push_requests SET targets_initialized=true WHERE event_id=$1', [e.eventId]);
            }
            return n;
        });
        if (!notification)
            return;
        try {
            const targets = await this.db.query("SELECT * FROM push_deliveries WHERE notification_id=$1 AND status='PENDING' ORDER BY device_token_id", [id]);
            for (let i = 0; i < targets.length; i += 500) {
                const chunk = targets.slice(i, i + 500), eligible: any[] = [];
                const [lease] = await this.db.query(`UPDATE push_requests SET lease_until=clock_timestamp()+interval '2 minutes'
          WHERE event_id=$1 AND lease_owner=$2 RETURNING event_id`, [e.eventId, owner]);
                if (!lease.length)
                    throw new Error('Quyền xử lý push đã thay đổi.');
                for (const t of chunk) {
                    const [token] = await this.db.query('SELECT token,user_id FROM user_push_tokens WHERE id=$1', [t.device_token_id]);
                    if (!token || token.user_id !== notification.recipient_id) {
                        await this.db.query('UPDATE push_deliveries SET status=$2 WHERE id=$1', [t.id, token ? 'SKIPPED_OWNERSHIP' : 'SKIPPED_MISSING']);
                    }
                    else
                        eligible.push({ ...t, token: token.token });
                }
                if (!eligible.length)
                    continue;
                await this.db.query('UPDATE push_deliveries SET attempts=attempts+1 WHERE id=ANY($1::uuid[])', [eligible.map(t => t.id)]);
                // No PII in visible push: fetch owner-scoped notification after opening.
                const results = await this.gateway.sendToTokens(eligible.map(t => t.token), { title: 'RouteShare', body: 'Bạn có thông báo mới.', data: { notificationId: id } });
                for (const t of eligible) {
                    const result = results.find(r => r.token === t.token);
                    if (result?.status === 'success')
                        await this.db.query("UPDATE push_deliveries SET status='SENT',sent_at=clock_timestamp(),last_error=NULL WHERE id=$1", [t.id]);
                    else if (result?.status === 'invalid')
                        await this.db.transaction(async (m) => {
                            await m.query('DELETE FROM user_push_tokens WHERE id=$1 AND user_id=$2 AND token=$3', [t.device_token_id, notification.recipient_id, t.token]);
                            await m.query("UPDATE push_deliveries SET status='SKIPPED_INVALID' WHERE id=$1", [t.id]);
                        });
                    else
                        await this.db.query("UPDATE push_deliveries SET last_error='TRANSIENT' WHERE id=$1", [t.id]);
                }
            }
            const [{ count }] = await this.db.query("SELECT count(*) FROM push_deliveries WHERE notification_id=$1 AND status='PENDING'", [id]);
            if (Number(count))
                throw new Error('Một số thiết bị chưa nhận thông báo.');
            await this.db.query('UPDATE push_requests SET completed_at=clock_timestamp() WHERE event_id=$1 AND lease_owner=$2', [e.eventId, owner]);
        }
        finally {
            await this.db.query('UPDATE push_requests SET lease_owner=NULL,lease_until=NULL WHERE event_id=$1 AND lease_owner=$2', [e.eventId, owner]);
        }
    }
}
