import { DomainEvent } from '../../../core/events/domain-event.base';
import { VehicleType } from '../enums/vehicle-type.enum';

export class VehicleVerificationApprovedEvent extends DomainEvent {
  readonly eventName = 'vehicle.verification.approved';

  constructor(
    public readonly vehicleId: string,
    public readonly driverId: string,
    public readonly vehicleType: VehicleType,
    public readonly plateNumber: string,
    metadata?: Record<string, any>,
  ) {
    super(vehicleId, metadata);
  }
}
