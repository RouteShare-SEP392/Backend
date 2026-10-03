import { DomainEvent } from '../../../core/events/domain-event.base';

export class TripDepartureReminderEvent extends DomainEvent {
  readonly eventName = 'trip.departure.reminder';

  constructor(
    public readonly tripId: string,
    public readonly driverId: string,
    public readonly departureTime: Date,
    metadata?: Record<string, any>,
  ) {
    super(tripId, metadata);
  }
}
