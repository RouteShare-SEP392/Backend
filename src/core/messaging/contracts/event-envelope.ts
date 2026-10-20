import * as Joi from 'joi';

export interface EventEnvelope {
    eventId: string;
    eventName: string;
    schemaVersion: 1;
    aggregateId: string;
    aggregateVersion: number;
    occurredAt: string;
    correlationId: string;
    payload: Record<string, unknown>;
}
export class PermanentMessageError extends Error {
}
export interface DeliveryHeaders {
    retryAttempt?: number;
    replayId?: string;
}

const uuid = () => Joi.string().guid({ version: ['uuidv4', 'uuidv5'] }).required();
const envelope = Joi.object({
  eventId: uuid(), eventName: Joi.string().required(), schemaVersion: Joi.valid(1).required(),
  aggregateId: uuid(), aggregateVersion: Joi.number().integer().min(1).required(),
  occurredAt: Joi.string().isoDate().required(), correlationId: uuid(), payload: Joi.object().required(),
}).unknown(false);

export function parseEnvelope(input: unknown): EventEnvelope {
  const result = envelope.validate(input, { convert: false });
  if (result.error) throw new PermanentMessageError('Cấu trúc sự kiện không hợp lệ.');
  return result.value;
}
