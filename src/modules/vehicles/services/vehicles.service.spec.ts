import { StorageService } from '../../../core/storage/storage.service';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';
import { VehiclesService } from './vehicles.service';
import { Vehicle } from '../entities/vehicle.entity';
import { VehicleVerification } from '../entities/vehicle-verification.entity';
import { DriverProfile } from '../../drivers/entities/driver-profile.entity';
import { DriversService } from '../../drivers/services/drivers.service';
import { VehicleType } from '../enums/vehicle-type.enum';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';

describe('VehiclesService', () => {
  let service: VehiclesService;
  let vehicleRepo: any;
  let vehicleVerificationRepo: any;
  let driverProfileRepo: any;
  let driversService: any;
  let configService: any;
  const delivery = { persist: jest.fn(), enqueueCreated: jest.fn() };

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
    delivery.persist.mockReset().mockResolvedValue([]);
    delivery.enqueueCreated.mockReset().mockResolvedValue(undefined);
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
      findOneOrFail: jest.fn().mockResolvedValue(mockProfile),
    };

    driversService = {
      checkLicenseCompatibility: jest.fn().mockResolvedValue(false),
    };

    vehicleVerificationRepo.manager = {
      transaction: async (run: (manager: unknown) => Promise<unknown>) => run({
        getRepository: (entity: unknown) => entity === VehicleVerification ? vehicleVerificationRepo
          : entity === DriverProfile ? driverProfileRepo : vehicleRepo,
      }),
    };

    configService = {
      get: jest.fn((key: string, defaultValue?: any) => defaultValue || 'development'),
    };


    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VehiclesService,
        { provide: StorageService, useValue: new StorageService(new ConfigService({})) },
        { provide: getRepositoryToken(Vehicle), useValue: vehicleRepo },
        { provide: getRepositoryToken(VehicleVerification), useValue: vehicleVerificationRepo },
        { provide: getRepositoryToken(DriverProfile), useValue: driverProfileRepo },
        { provide: DriversService, useValue: driversService },
        { provide: ConfigService, useValue: configService },
        { provide: NotificationDeliveryService, useValue: delivery },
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
      driversService.checkLicenseCompatibility.mockResolvedValue(true);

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

    it('requires an approved compatible license and exactly two seats for a new motorbike', async () => {
      const input = {
        make: 'Honda', model: 'Vision', color: 'Trắng', plateNumber: '29A-123.45',
        vehicleType: VehicleType.MOTORBIKE, seatCapacity: 2, comfortFeatures: [],
      };

      await expect(service.createVehicle('uuid-user-1', input)).rejects.toThrow(BadRequestException);
      expect(driversService.checkLicenseCompatibility).toHaveBeenCalledWith(mockProfile.id, VehicleType.MOTORBIKE);
      driversService.checkLicenseCompatibility.mockResolvedValue(true);
      await expect(service.createVehicle('uuid-user-1', { ...input, seatCapacity: 3 })).rejects.toThrow(BadRequestException);
      expect(vehicleRepo.save).not.toHaveBeenCalled();
      await expect(service.createVehicle('uuid-user-1', input)).resolves.toMatchObject({
        verificationStatus: VerificationStatus.NOT_SUBMITTED,
        seatCapacity: 2,
      });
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

  it('resets REJECTED vehicle back to PENDING and clears rejectReason on resubmission', async () => {
    vehicleRepo.findOne.mockResolvedValue({
      ...mockVehicle,
      verificationStatus: VerificationStatus.REJECTED,
      rejectReason: 'Cà-vẹt hết hạn',
    });
    const result = await service.submitVerification('uuid-user-1', {
      vehicleId: 'uuid-vehicle-1',
      documentNumber: '123456',
      frontPhotoUrl: 'uploads/uuid-user-1/vehicle_registration/front.jpg',
    } as any);
    expect(result.vehicle.verificationStatus).toBe(VerificationStatus.PENDING);
    expect(result.vehicle.rejectReason).toBeNull();
    expect(vehicleRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        verificationStatus: VerificationStatus.PENDING,
        rejectReason: null,
      }),
    );
  });

  describe('adminReviewVerification', () => {
    beforeEach(() => vehicleRepo.findOne.mockImplementation(async () => ({ ...mockVehicle })));

    it('preserves a decision already made by another admin', async () => {
      vehicleVerificationRepo.findOne.mockResolvedValue({ ...mockVerification, status: VerificationStatus.APPROVED });
      await expect(service.adminReviewVerification('admin-uuid', {
        verificationId: 'resolved-document',
        status: VerificationStatus.REJECTED,
        rejectionReason: 'Kiểm tra lại',
      })).rejects.toThrow('Hồ sơ đã được xử lý');
      expect(vehicleVerificationRepo.save).not.toHaveBeenCalled();
    });

    it('should reject vehicle approval if driver lacks compatible license', async () => {
      vehicleVerificationRepo.findOne.mockResolvedValue({
        ...mockVerification,
        vehicle: { ...mockVehicle, vehicleType: VehicleType.CAR_4_SEATS },
      });
      // Driver has no B license
      driversService.checkLicenseCompatibility.mockResolvedValue(false);

      await expect(
        service.adminReviewVerification('admin-uuid', {
          verificationId: 'uuid-vv-1',
          status: VerificationStatus.APPROVED,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(vehicleVerificationRepo.save).not.toHaveBeenCalled();
    });

    it('should approve vehicle if driver has compatible license', async () => {
      vehicleVerificationRepo.findOne.mockResolvedValue({
        ...mockVerification,
        vehicle: { ...mockVehicle, vehicleType: VehicleType.CAR_4_SEATS },
      });
      driversService.checkLicenseCompatibility.mockResolvedValue(true);

      const result = await service.adminReviewVerification('admin-uuid', {
        verificationId: 'uuid-vv-1',
        status: VerificationStatus.APPROVED,
      });

      expect(result.status).toBe(VerificationStatus.APPROVED);
      expect(vehicleRepo.save).toHaveBeenCalled();
      expect(delivery.persist).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        type: 'vehicle.document.approved', driverProfileId: 'uuid-driver-1',
        messages: [expect.objectContaining({ recipientId: 'uuid-user-1', title: 'Xe 29A12345 đã được duyệt' })],
      }));
    });

    it('tells the owner why the vehicle paper was rejected', async () => {
      vehicleVerificationRepo.findOne.mockResolvedValue({ ...mockVerification });
      await service.adminReviewVerification('admin-uuid', {
        verificationId: 'uuid-vv-1', status: VerificationStatus.REJECTED, rejectionReason: 'Ảnh mờ',
      });
      const [, batch] = delivery.persist.mock.calls[0];
      expect(batch.type).toBe('vehicle.document.rejected');
      expect(batch.messages[0].body).toContain('Lý do: Ảnh mờ');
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
      driversService.checkLicenseCompatibility.mockResolvedValue(true);

      const result = await service.validateVehicleDriverCompatibility('uuid-driver-1', 'uuid-vehicle-1');
      expect(result).toBeDefined();
      expect(driversService.checkLicenseCompatibility).toHaveBeenCalledWith('uuid-driver-1', VehicleType.CAR_4_SEATS);
      expect(result.id).toBe('uuid-vehicle-1');
    });

    it('rejects missing/unowned vehicle and incompatible driver license during trip validation', async () => {
      vehicleRepo.findOne.mockResolvedValueOnce(null);
      await expect(
        service.validateVehicleDriverCompatibility('uuid-driver-1', 'missing-vehicle'),
      ).rejects.toThrow(NotFoundException);

      vehicleRepo.findOne.mockResolvedValueOnce({
        ...mockVehicle,
        verificationStatus: VerificationStatus.APPROVED,
        isActive: true,
      });
      driversService.checkLicenseCompatibility.mockResolvedValueOnce(false);
      await expect(
        service.validateVehicleDriverCompatibility('uuid-driver-1', 'uuid-vehicle-1'),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
