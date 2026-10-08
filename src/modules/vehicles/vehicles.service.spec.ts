import { StorageService } from '../../core/storage/storage.service';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { VehiclesService } from './vehicles.service';
import { Vehicle } from './entities/vehicle.entity';
import { VehicleVerification } from './entities/vehicle-verification.entity';
import { DriverProfile } from '../drivers/entities/driver-profile.entity';
import { DriverVerification } from '../drivers/entities/driver-verification.entity';
import { VehicleType } from './enums/vehicle-type.enum';
import { VerificationStatus } from '../../common/enums/verification-status.enum';
import { DriverVerificationType } from '../drivers/enums/driver-verification-type.enum';
import { LicenseClass } from '../drivers/enums/license-class.enum';

describe('VehiclesService', () => {
  let service: VehiclesService;
  let vehicleRepo: any;
  let vehicleVerificationRepo: any;
  let driverProfileRepo: any;
  let driverVerificationRepo: any;
  let configService: any;
  let eventEmitter: any;

  const mockProfile: Partial<DriverProfile> = {
    id: 'uuid-driver-1',
    userId: 'uuid-user-1',
    verificationStatus: VerificationStatus.APPROVED,
  };

  const mockVehicle: Partial<Vehicle> = {
    id: 'uuid-vehicle-1',
    driverProfileId: 'uuid-driver-1',
    make: 'Toyota',
    model: 'Vios',
    plateNumber: '29A12345',
    vehicleType: VehicleType.CAR_4_SEATS,
    seatCapacity: 3,
    verificationStatus: VerificationStatus.NOT_SUBMITTED,
    isActive: true,
  };

  const mockVerification: Partial<VehicleVerification> = {
    id: 'uuid-vv-1',
    vehicleId: 'uuid-vehicle-1',
    documentNumber: '123456',
    status: VerificationStatus.PENDING,
    vehicle: mockVehicle as Vehicle,
  };

  beforeEach(async () => {
    vehicleRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((dto) => ({ ...dto, id: 'uuid-vehicle-1' })),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };

    vehicleVerificationRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((dto) => ({ ...dto, id: 'uuid-vv-1' })),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };

    driverProfileRepo = {
      findOne: jest.fn().mockResolvedValue(mockProfile),
    };

    driverVerificationRepo = {
      find: jest.fn().mockResolvedValue([]),
    };

    configService = {
      get: jest.fn((key: string, defaultValue?: any) => defaultValue || 'development'),
    };

    eventEmitter = {
      emit: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VehiclesService,
        { provide: StorageService, useValue: new StorageService(new ConfigService({})) },
        { provide: getRepositoryToken(Vehicle), useValue: vehicleRepo },
        { provide: getRepositoryToken(VehicleVerification), useValue: vehicleVerificationRepo },
        { provide: getRepositoryToken(DriverProfile), useValue: driverProfileRepo },
        { provide: getRepositoryToken(DriverVerification), useValue: driverVerificationRepo },
        { provide: ConfigService, useValue: configService },
        { provide: EventEmitter2, useValue: eventEmitter },
      ],
    }).compile();

    service = module.get<VehiclesService>(VehiclesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createVehicle', () => {
    it('should throw BadRequestException if user has no driver profile', async () => {
      driverProfileRepo.findOne.mockResolvedValue(null);

      await expect(
        service.createVehicle('uuid-user-1', {
          make: 'Toyota',
          model: 'Vios',
          color: 'Trắng',
          plateNumber: '29A-123.45',
          vehicleType: VehicleType.CAR_4_SEATS,
          seatCapacity: 3,
          comfortFeatures: [],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw ConflictException if plate number already exists', async () => {
      vehicleRepo.findOne.mockResolvedValue(mockVehicle);

      await expect(
        service.createVehicle('uuid-user-1', {
          make: 'Toyota',
          model: 'Vios',
          color: 'Trắng',
          plateNumber: '29A-123.45',
          vehicleType: VehicleType.CAR_4_SEATS,
          seatCapacity: 3,
          comfortFeatures: [],
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should clean plate number and create vehicle successfully', async () => {
      vehicleRepo.findOne.mockResolvedValue(null);

      const result = await service.createVehicle('uuid-user-1', {
        make: 'Toyota',
        model: 'Vios',
        color: 'Trắng',
        plateNumber: '29A-123.45',
        vehicleType: VehicleType.CAR_4_SEATS,
        seatCapacity: 3,
        comfortFeatures: [],
      });

      expect(result.plateNumber).toBe('29A12345');
      expect(vehicleRepo.save).toHaveBeenCalled();
    });
  });

  describe('checkLicenseCompatibility', () => {
    it('should return false if driver has no approved licenses', async () => {
      driverVerificationRepo.find.mockResolvedValue([]);
      const isCompat = await service.checkLicenseCompatibility('uuid-driver-1', VehicleType.CAR_4_SEATS);
      expect(isCompat).toBe(false);
    });

    it('should return false if vehicle is CAR but driver only has A1 motorbike license', async () => {
      driverVerificationRepo.find.mockResolvedValue([
        {
          type: DriverVerificationType.DRIVER_LICENSE,
          licenseClass: LicenseClass.A1,
          status: VerificationStatus.APPROVED,
        },
      ]);

      const isCompat = await service.checkLicenseCompatibility('uuid-driver-1', VehicleType.CAR_4_SEATS);
      expect(isCompat).toBe(false);
    });

    it('should return true if vehicle is CAR and driver has B2 license', async () => {
      driverVerificationRepo.find.mockResolvedValue([
        {
          type: DriverVerificationType.DRIVER_LICENSE,
          licenseClass: LicenseClass.B2,
          status: VerificationStatus.APPROVED,
        },
      ]);

      const isCompat = await service.checkLicenseCompatibility('uuid-driver-1', VehicleType.CAR_4_SEATS);
      expect(isCompat).toBe(true);
    });

    it('should return true if vehicle is MOTORBIKE and driver has A1 license', async () => {
      driverVerificationRepo.find.mockResolvedValue([
        {
          type: DriverVerificationType.DRIVER_LICENSE,
          licenseClass: LicenseClass.A1,
          status: VerificationStatus.APPROVED,
        },
      ]);

      const isCompat = await service.checkLicenseCompatibility('uuid-driver-1', VehicleType.MOTORBIKE);
      expect(isCompat).toBe(true);
    });
  });

  it('rejects cross-purpose vehicle documents before saving', async () => {
    vehicleRepo.findOne.mockResolvedValue({ ...mockVehicle });
    await expect(service.submitVerification('uuid-user-1', {
      vehicleId: 'uuid-vehicle-1', documentNumber: '123456',
      frontPhotoUrl: 'uploads/uuid-user-1/avatar/front.jpg',
    } as any)).rejects.toThrow();
    expect(vehicleVerificationRepo.save).not.toHaveBeenCalled();
  });

  it('submits own vehicle document and attaches owner for authorized response', async () => {
    vehicleRepo.findOne.mockResolvedValue({ ...mockVehicle });
    const result = await service.submitVerification('uuid-user-1', {
      vehicleId: 'uuid-vehicle-1', documentNumber: '123456',
      frontPhotoUrl: 'uploads/uuid-user-1/vehicle_registration/front.jpg',
    } as any);
    expect(result.frontPhotoUrl).toBe('uploads/uuid-user-1/vehicle_registration/front.jpg');
    expect(result.vehicle.driverProfile.userId).toBe('uuid-user-1');
  });

  describe('adminReviewVerification', () => {
    it('should reject vehicle approval if driver lacks compatible license', async () => {
      vehicleVerificationRepo.findOne.mockResolvedValue({
        ...mockVerification,
        vehicle: { ...mockVehicle, vehicleType: VehicleType.CAR_4_SEATS },
      });
      // Driver has no B license
      driverVerificationRepo.find.mockResolvedValue([]);

      await expect(
        service.adminReviewVerification('admin-uuid', {
          verificationId: 'uuid-vv-1',
          status: VerificationStatus.APPROVED,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should approve vehicle if driver has compatible license', async () => {
      vehicleVerificationRepo.findOne.mockResolvedValue({
        ...mockVerification,
        vehicle: { ...mockVehicle, vehicleType: VehicleType.CAR_4_SEATS },
      });
      driverVerificationRepo.find.mockResolvedValue([
        {
          type: DriverVerificationType.DRIVER_LICENSE,
          licenseClass: LicenseClass.B2,
          status: VerificationStatus.APPROVED,
        },
      ]);

      const result = await service.adminReviewVerification('admin-uuid', {
        verificationId: 'uuid-vv-1',
        status: VerificationStatus.APPROVED,
      });

      expect(result.status).toBe(VerificationStatus.APPROVED);
      expect(vehicleRepo.save).toHaveBeenCalled();
      expect(eventEmitter.emit).toHaveBeenCalledWith('vehicle.verification.approved', expect.any(Object));
    });
  });

  describe('validateVehicleDriverCompatibility', () => {
    it('should throw ForbiddenException if vehicle is not approved', async () => {
      vehicleRepo.findOne.mockResolvedValue({
        ...mockVehicle,
        verificationStatus: VerificationStatus.PENDING,
      });

      await expect(
        service.validateVehicleDriverCompatibility('uuid-driver-1', 'uuid-vehicle-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw BadRequestException if vehicle is inactive', async () => {
      vehicleRepo.findOne.mockResolvedValue({
        ...mockVehicle,
        verificationStatus: VerificationStatus.APPROVED,
        isActive: false,
      });

      await expect(
        service.validateVehicleDriverCompatibility('uuid-driver-1', 'uuid-vehicle-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should successfully return vehicle when approved, active, and driver has compatible license', async () => {
      vehicleRepo.findOne.mockResolvedValue({
        ...mockVehicle,
        verificationStatus: VerificationStatus.APPROVED,
        isActive: true,
      });
      driverVerificationRepo.find.mockResolvedValue([
        {
          type: DriverVerificationType.DRIVER_LICENSE,
          licenseClass: LicenseClass.B2,
          status: VerificationStatus.APPROVED,
        },
      ]);

      const result = await service.validateVehicleDriverCompatibility('uuid-driver-1', 'uuid-vehicle-1');
      expect(result).toBeDefined();
      expect(result.id).toBe('uuid-vehicle-1');
    });
  });
});
