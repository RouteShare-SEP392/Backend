import { DriverVerificationApprovedEvent } from './driver-verification-approved.event';
import { DriverVerificationRejectedEvent } from './driver-verification-rejected.event';
import { VehicleVerificationApprovedEvent } from '../../vehicles/events/vehicle-verification-approved.event';
import { DriverVerificationType } from '../enums/driver-verification-type.enum';
import { LicenseClass } from '../enums/license-class.enum';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';

describe('KYC Domain Events', () => {
  it('should instantiate DriverVerificationApprovedEvent with metadata and UUID eventId', () => {
    const event = new DriverVerificationApprovedEvent(
      'uuid-driver-1',
      'uuid-user-1',
      DriverVerificationType.DRIVER_LICENSE,
      LicenseClass.B2,
    );

    expect(event.eventName).toBe('driver.verification.approved');
    expect(event.driverId).toBe('uuid-driver-1');
    expect(event.licenseClass).toBe(LicenseClass.B2);
    expect(event.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(event.occurredAt).toBeInstanceOf(Date);
  });

  it('should instantiate DriverVerificationRejectedEvent with rejection reason', () => {
    const event = new DriverVerificationRejectedEvent(
      'uuid-driver-1',
      'uuid-user-1',
      DriverVerificationType.IDENTITY_CARD,
      'Ảnh chụp mờ, không nhìn rõ số CCCD',
    );

    expect(event.eventName).toBe('driver.verification.rejected');
    expect(event.reason).toContain('Ảnh chụp mờ');
    expect(event.aggregateId).toBe('uuid-driver-1');
  });

  it('should instantiate VehicleVerificationApprovedEvent with vehicle details', () => {
    const event = new VehicleVerificationApprovedEvent(
      'uuid-vehicle-1',
      'uuid-driver-1',
      VehicleType.CAR_4_SEATS,
      '30F-99999',
    );

    expect(event.eventName).toBe('vehicle.verification.approved');
    expect(event.vehicleId).toBe('uuid-vehicle-1');
    expect(event.plateNumber).toBe('30F-99999');
  });
});
