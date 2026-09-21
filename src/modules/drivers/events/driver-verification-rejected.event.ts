import { DomainEvent } from '../../../core/events/domain-event.base';
import { DriverVerificationType } from '../enums/driver-verification-type.enum';

export class DriverVerificationRejectedEvent extends DomainEvent {
  readonly eventName = 'driver.verification.rejected';

  constructor(
    public readonly driverId: string,
    public readonly userId: string,
    public readonly verificationType: DriverVerificationType,
    public readonly reason: string,
    metadata?: Record<string, any>,
  ) {
    super(driverId, metadata);
  }
}
