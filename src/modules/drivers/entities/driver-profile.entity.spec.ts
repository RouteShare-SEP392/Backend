import { DriverProfile } from './driver-profile.entity';
import { DriverVerification } from './driver-verification.entity';
import { Vehicle } from '../../vehicles/entities/vehicle.entity';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { DriverVerificationType } from '../enums/driver-verification-type.enum';
import { LicenseClass } from '../enums/license-class.enum';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';

describe('Driver & Vehicle Entities', () => {
  it('should instantiate DriverProfile with correct default values', () => {
    const profile = new DriverProfile();
    profile.id = 'uuid-driver-1';
    profile.userId = 'uuid-user-1';
    profile.bio = 'Tài xế nhiều năm kinh nghiệm';
    profile.experienceYears = 3;
    profile.verificationStatus = VerificationStatus.NOT_SUBMITTED;

    expect(profile.id).toBe('uuid-driver-1');
    expect(profile.userId).toBe('uuid-user-1');
    expect(profile.verificationStatus).toBe(VerificationStatus.NOT_SUBMITTED);
    expect(profile.experienceYears).toBe(3);
  });

  it('should instantiate DriverVerification with license class', () => {
    const verification = new DriverVerification();
    verification.id = 'uuid-verif-1';
    verification.driverProfileId = 'uuid-driver-1';
    verification.type = DriverVerificationType.DRIVER_LICENSE;
    verification.licenseClass = LicenseClass.B2;
    verification.documentNumber = '012345678901';
    verification.frontPhotoUrl = 'https://s3.aws.com/front.jpg';
    verification.backPhotoUrl = 'https://s3.aws.com/back.jpg';
    verification.status = VerificationStatus.PENDING;

    expect(verification.type).toBe(DriverVerificationType.DRIVER_LICENSE);
    expect(verification.licenseClass).toBe(LicenseClass.B2);
    expect(verification.status).toBe(VerificationStatus.PENDING);
  });

  it('should instantiate Vehicle with vehicle type and comfort features', () => {
    const vehicle = new Vehicle();
    vehicle.id = 'uuid-vehicle-1';
    vehicle.driverProfileId = 'uuid-driver-1';
    vehicle.make = 'Toyota';
    vehicle.model = 'Vios';
    vehicle.plateNumber = '29A-12345';
    vehicle.vehicleType = VehicleType.CAR_4_SEATS;
    vehicle.seatCapacity = 3;
    vehicle.comfortFeatures = ['AIR_CONDITIONER', 'CHARGER'];
    vehicle.verificationStatus = VerificationStatus.NOT_SUBMITTED;
    vehicle.isActive = true;

    expect(vehicle.vehicleType).toBe(VehicleType.CAR_4_SEATS);
    expect(vehicle.plateNumber).toBe('29A-12345');
    expect(vehicle.comfortFeatures).toContain('AIR_CONDITIONER');
    expect(vehicle.isActive).toBe(true);
  });
});
