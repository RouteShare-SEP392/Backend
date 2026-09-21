import { DomainEvent } from '../../../core/events/domain-event.base';
import { DriverVerificationType } from '../enums/driver-verification-type.enum';
import { LicenseClass } from '../enums/license-class.enum';

export class DriverVerificationApprovedEvent extends DomainEvent {
  readonly eventName = 'driver.verification.approved';

  constructor(
    public readonly driverId: string,
    public readonly userId: string,
    public readonly verificationType: DriverVerificationType,
    public readonly licenseClass?: LicenseClass,
    metadata?: Record<string, any>,
  ) {
    super(driverId, metadata);
  }
}
