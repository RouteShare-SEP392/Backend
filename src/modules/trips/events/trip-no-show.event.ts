import { DomainEvent } from '../../../core/events/domain-event.base';

export class TripNoShowDetectedEvent extends DomainEvent {
  readonly eventName = 'trip.no_show';

  constructor(
    public readonly tripId: string,
    public readonly driverId: string,
    public readonly affectedBookingIds: string[],
    public readonly passengerIds: string[],
    metadata?: Record<string, any>,
  ) {
    super(tripId, metadata);
  }
}
