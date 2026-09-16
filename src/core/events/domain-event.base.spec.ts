import { DomainEvent } from './domain-event.base';

class TestDomainEvent extends DomainEvent {
  readonly eventName = 'test.event';

  constructor(
    aggregateId?: string,
    metadata?: Record<string, any>,
    public readonly customData?: string,
  ) {
    super(aggregateId, metadata);
  }
}

describe('DomainEvent', () => {
  const UUID_V4_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  it('should auto-generate eventId as a valid UUID and occurredAt as a Date', () => {
    const before = new Date();
    const event = new TestDomainEvent();
    const after = new Date();

    expect(event.eventId).toBeDefined();
    expect(typeof event.eventId).toBe('string');
    expect(event.eventId).toMatch(UUID_V4_REGEX);

    expect(event.occurredAt).toBeInstanceOf(Date);
    expect(event.occurredAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(event.occurredAt.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('should set eventName correctly', () => {
    const event = new TestDomainEvent();
    expect(event.eventName).toBe('test.event');
  });

  it('should set aggregateId and metadata when provided', () => {
    const aggregateId = 'agg-123';
    const metadata = { userId: 'user-456', correlationId: 'corr-789' };
    const event = new TestDomainEvent(aggregateId, metadata, 'custom-payload');

    expect(event.aggregateId).toBe(aggregateId);
    expect(event.metadata).toEqual(metadata);
    expect(event.customData).toBe('custom-payload');
  });

  it('should leave aggregateId and metadata undefined when not provided', () => {
    const event = new TestDomainEvent();

    expect(event.aggregateId).toBeUndefined();
    expect(event.metadata).toBeUndefined();
  });
});
