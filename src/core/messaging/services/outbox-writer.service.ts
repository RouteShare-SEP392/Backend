import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { EventEnvelope, parseEnvelope } from '../contracts/event-envelope';
@Injectable()
export class OutboxWriter {
    async append(manager: EntityManager, envelope: EventEnvelope): Promise<void> {
        parseEnvelope(envelope);
        if (!manager.queryRunner?.isTransactionActive)
            throw new Error('Outbox phải được ghi trong transaction.');
        await manager.query(`INSERT INTO outbox_events(event_id,event_name,aggregate_id,aggregate_version,envelope,occurred_at)
      VALUES($1,$2,$3,$4,$5::jsonb,$6)`, [envelope.eventId, envelope.eventName, envelope.aggregateId,
            envelope.aggregateVersion, JSON.stringify(envelope), envelope.occurredAt]);
    }
}
