import { DomainEvent } from '../../../core/events/domain-event.base';

export class VehicleVerificationRejectedEvent extends DomainEvent {
  readonly eventName = 'vehicle.verification.rejected';

  constructor(
    public readonly vehicleId: string,
    public readonly driverId: string,
    public readonly reason: string,
    metadata?: Record<string, any>,
  ) {
    super(vehicleId, metadata);
  }
}
