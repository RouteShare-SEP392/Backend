import { StorageService } from '../../../core/storage/storage.service';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';
import { DriversService } from './drivers.service';
import { DriverProfile } from '../entities/driver-profile.entity';
import { DriverVerification } from '../entities/driver-verification.entity';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { DriverVerificationType } from '../enums/driver-verification-type.enum';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';
import { LicenseClass } from '../enums/license-class.enum';

describe('DriversService', () => {
  let service: DriversService;
  let driverProfileRepo: any;
  let driverVerificationRepo: any;
  let configService: any;
  const delivery = { persist: jest.fn(), enqueueCreated: jest.fn() };
  const sentNotice = () => {
    const [, batch] = delivery.persist.mock.calls[0];
    return { type: batch.type, driverProfileId: batch.driverProfileId, ...batch.messages[0] };
  };

  const mockProfile: Partial<DriverProfile> = {
    id: 'uuid-driver-1',
    userId: 'uuid-user-1',
    bio: 'Kinh nghiệm 5 năm',
    experienceYears: 5,
    noShowStrikeCount: 0,
    verificationStatus: VerificationStatus.NOT_SUBMITTED,
  };

  const mockVerification: Partial<DriverVerification> = {
    id: 'uuid-verif-1',
    driverProfileId: 'uuid-driver-1',
    type: DriverVerificationType.DRIVER_LICENSE,
    licenseClass: LicenseClass.B2,
    documentNumber: '123456789012',
    frontPhotoUrl: 'uploads/uuid-user-1/driver_license/front.jpg',
    status: VerificationStatus.PENDING,
    driverProfile: mockProfile as DriverProfile,
  };

  beforeEach(async () => {
    delivery.persist.mockReset().mockResolvedValue([{ id: 'notice-1' }]);
    delivery.enqueueCreated.mockReset().mockResolvedValue(undefined);
    driverProfileRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((dto) => ({ ...dto, id: 'uuid-driver-1' })),
      save: jest.fn((entity) => Promise.resolve(entity)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    driverVerificationRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((dto) => ({ ...dto, id: 'uuid-verif-1' })),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };

    driverVerificationRepo.manager = {
      transaction: async (run: (manager: unknown) => Promise<unknown>) => run({
        getRepository: (entity: unknown) => entity === DriverVerification ? driverVerificationRepo : driverProfileRepo,
      }),
    };

    configService = {
      get: jest.fn((key: string, defaultValue?: any) => defaultValue || 'development'),
    };


    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DriversService,
        { provide: StorageService, useValue: new StorageService(new ConfigService({})) },
        { provide: getRepositoryToken(DriverProfile), useValue: driverProfileRepo },
        { provide: getRepositoryToken(DriverVerification), useValue: driverVerificationRepo },
        { provide: ConfigService, useValue: configService },
        { provide: NotificationDeliveryService, useValue: delivery },
      ],
    }).compile();

    service = module.get<DriversService>(DriversService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getOrCreateProfile', () => {
    it('should create new profile if none exists', async () => {
      const result = await service.getOrCreateProfile('uuid-user-1', {
        bio: 'Tài xế mới',
        experienceYears: 2,
      });

      expect(result.id).toBe('uuid-driver-1');
      expect(driverProfileRepo.save).toHaveBeenCalled();
    });

    it('should update existing profile', async () => {
      driverProfileRepo.findOne.mockResolvedValue({ ...mockProfile });

      const result = await service.getOrCreateProfile('uuid-user-1', {
        bio: 'Cập nhật bio',
        experienceYears: 6,
      });

      expect(result.bio).toBe('Cập nhật bio');
      expect(result.experienceYears).toBe(6);
    });
  });

  describe('submitVerification', () => {
    it('should throw BadRequestException if DRIVER_LICENSE is submitted without licenseClass', async () => {
      await expect(
        service.submitVerification('uuid-user-1', {
          type: DriverVerificationType.DRIVER_LICENSE,
          documentNumber: '123456789012',
          frontPhotoUrl: 'uploads/uuid-user-1/driver_license/front.jpg',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects invalid IDENTITY_CARD length and accepts boundary 12-digit CCCD and 9-digit GPLX', async () => {
      driverProfileRepo.findOne.mockResolvedValue({ ...mockProfile });
      await expect(
        service.submitVerification('uuid-user-1', {
          type: DriverVerificationType.IDENTITY_CARD,
          documentNumber: '0792000123',
          frontPhotoUrl: 'uploads/uuid-user-1/identity_card/front.jpg',
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.submitVerification('uuid-user-1', {
          type: DriverVerificationType.IDENTITY_CARD,
          documentNumber: '000000000001',
          frontPhotoUrl: 'uploads/uuid-user-1/identity_card/front.jpg',
        }),
      ).resolves.toMatchObject({ status: VerificationStatus.PENDING });
      await expect(
        service.submitVerification('uuid-user-1', {
          type: DriverVerificationType.DRIVER_LICENSE,
          licenseClass: LicenseClass.A1,
          documentNumber: '123456789',
          frontPhotoUrl: 'uploads/uuid-user-1/driver_license/front.jpg',
        }),
      ).resolves.toMatchObject({ status: VerificationStatus.PENDING });
    });

    it('should successfully submit verification in PENDING status', async () => {
      driverProfileRepo.findOne.mockResolvedValue({ ...mockProfile });

      const result = await service.submitVerification('uuid-user-1', {
        type: DriverVerificationType.DRIVER_LICENSE,
        licenseClass: LicenseClass.B2,
        documentNumber: '123456789012',
        frontPhotoUrl: 'uploads/uuid-user-1/driver_license/front.jpg',
      });

      expect(result.status).toBe(VerificationStatus.PENDING);
      expect(driverVerificationRepo.save).toHaveBeenCalled();
    });

    it('should mark the profile PENDING without re-saving its stale verifications', async () => {
      // Loaded with relations, as getOrCreateProfile does — saving this entity
      // would make TypeORM null out driver_profile_id of the new verification.
      driverProfileRepo.findOne.mockResolvedValue({ ...mockProfile, verifications: [] });

      await service.submitVerification('uuid-user-1', {
        type: DriverVerificationType.IDENTITY_CARD,
        documentNumber: '043020006781',
        frontPhotoUrl: 'uploads/uuid-user-1/identity_card/front.jpg',
      });

      expect(driverProfileRepo.update).toHaveBeenCalledWith('uuid-driver-1', {
        verificationStatus: VerificationStatus.PENDING,
        rejectionReason: null,
      });
      expect(driverProfileRepo.save).not.toHaveBeenCalled();
    });

    it('should reset profile from REJECTED back to PENDING when resubmitting verification', async () => {
      driverProfileRepo.findOne.mockResolvedValue({
        ...mockProfile,
        verificationStatus: VerificationStatus.REJECTED,
        rejectionReason: 'Ảnh mờ',
        verifications: [],
      });

      const result = await service.submitVerification('uuid-user-1', {
        type: DriverVerificationType.IDENTITY_CARD,
        documentNumber: '043020006781',
        frontPhotoUrl: 'uploads/uuid-user-1/identity_card/front.jpg',
      });

      expect(driverProfileRepo.update).toHaveBeenCalledWith('uuid-driver-1', {
        verificationStatus: VerificationStatus.PENDING,
        rejectionReason: null,
      });
      expect(result.driverProfile.verificationStatus).toBe(VerificationStatus.PENDING);
      expect(result.driverProfile.rejectionReason).toBeNull();
    });

    it('keeps the driver-rights revocation when the driver submits another document', async () => {
      driverProfileRepo.findOne.mockResolvedValue({
        ...mockProfile, verificationStatus: VerificationStatus.REJECTED, noShowStrikeCount: 3,
      });
      const result = await service.submitVerification('uuid-user-1', {
        type: DriverVerificationType.IDENTITY_CARD,
        documentNumber: '043020006781',
        frontPhotoUrl: 'uploads/uuid-user-1/identity_card/front.jpg',
      });

      expect(result.status).toBe(VerificationStatus.PENDING);
      expect(result.driverProfile.verificationStatus).toBe(VerificationStatus.REJECTED);
      expect(driverProfileRepo.update).not.toHaveBeenCalled();
    });
  });

  it('rejects another user document before saving verification', async () => {
    driverProfileRepo.findOne.mockResolvedValue({ ...mockProfile });
    await expect(service.submitVerification('uuid-user-1', {
      type: DriverVerificationType.IDENTITY_CARD, documentNumber: '043020006781',
      frontPhotoUrl: 'uploads/other/identity_card/front.jpg',
    })).rejects.toThrow();
    expect(driverVerificationRepo.save).not.toHaveBeenCalled();
  });

  describe('adminReviewVerification', () => {
    beforeEach(() => driverProfileRepo.findOne.mockImplementation(async () => ({ ...mockProfile })));

    it('preserves a decision already made by another admin', async () => {
      driverVerificationRepo.findOne.mockResolvedValue({ ...mockVerification, status: VerificationStatus.APPROVED });
      await expect(service.adminReviewVerification('admin-uuid', {
        verificationId: 'resolved-document',
        status: VerificationStatus.REJECTED,
        rejectionReason: 'Kiểm tra lại',
      })).rejects.toThrow('Hồ sơ đã được xử lý');
      expect(delivery.persist).not.toHaveBeenCalled();
      expect(driverVerificationRepo.save).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException if verification not found', async () => {
      await expect(
        service.adminReviewVerification('admin-uuid', {
          verificationId: 'non-existent',
          status: VerificationStatus.APPROVED,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if REJECTED without reason', async () => {
      driverVerificationRepo.findOne.mockResolvedValue({ ...mockVerification });

      await expect(
        service.adminReviewVerification('admin-uuid', {
          verificationId: 'uuid-verif-1',
          status: VerificationStatus.REJECTED,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should approve verification and promote driver profile when both CCCD and GPLX are approved', async () => {
      driverVerificationRepo.findOne.mockResolvedValue({ ...mockVerification });
      driverVerificationRepo.find.mockResolvedValue([
        { type: DriverVerificationType.IDENTITY_CARD, status: VerificationStatus.APPROVED },
        { type: DriverVerificationType.DRIVER_LICENSE, status: VerificationStatus.APPROVED },
      ]);

      const result = await service.adminReviewVerification('admin-uuid', {
        verificationId: 'uuid-verif-1',
        status: VerificationStatus.APPROVED,
      });

      expect(result.status).toBe(VerificationStatus.APPROVED);
      expect(driverProfileRepo.update).toHaveBeenCalledWith(
        'uuid-driver-1',
        expect.objectContaining({ verificationStatus: VerificationStatus.APPROVED }),
      );
      expect(sentNotice()).toMatchObject({ type: 'driver.document.approved', driverProfileId: 'uuid-driver-1',
        recipientId: 'uuid-user-1', title: 'Hồ sơ tài xế đã được duyệt' });
      expect(delivery.enqueueCreated).toHaveBeenCalledWith([{ id: 'notice-1' }]);
    });

    it('keeps the decision when the push queue is unavailable', async () => {
      driverVerificationRepo.findOne.mockResolvedValue({ ...mockVerification });
      delivery.enqueueCreated.mockRejectedValue(new Error('redis'));
      const result = await service.adminReviewVerification('admin-uuid', {
        verificationId: 'uuid-verif-1', status: VerificationStatus.APPROVED,
      });
      expect(result.status).toBe(VerificationStatus.APPROVED);
      expect(sentNotice().title).toBe('Giấy phép lái xe đã được duyệt');
    });

    it('should mark driver profile as REJECTED with rejectionReason when admin rejects verification', async () => {
      driverVerificationRepo.findOne.mockResolvedValue({
        ...mockVerification,
        driverProfile: { ...mockProfile, verificationStatus: VerificationStatus.PENDING },
      });

      const result = await service.adminReviewVerification('admin-uuid', {
        verificationId: 'uuid-verif-1',
        status: VerificationStatus.REJECTED,
        rejectionReason: 'Ảnh CCCD bị lóa',
      });

      expect(result.status).toBe(VerificationStatus.REJECTED);
      expect(driverProfileRepo.update).toHaveBeenCalledWith('uuid-driver-1', {
        verificationStatus: VerificationStatus.REJECTED,
        rejectionReason: 'Ảnh CCCD bị lóa',
      });
      expect(result.driverProfile.verificationStatus).toBe(VerificationStatus.REJECTED);
      expect(result.driverProfile.rejectionReason).toBe('Ảnh CCCD bị lóa');
      expect(sentNotice()).toMatchObject({ type: 'driver.document.rejected', title: 'Giấy phép lái xe bị từ chối' });
      expect(sentNotice().body).toContain('Ảnh CCCD bị lóa');
    });

    it.each([VerificationStatus.APPROVED, VerificationStatus.PENDING])(
      'keeps or restores a %s profile when rejecting an extra license',
      async (verificationStatus) => {
        const verifiedAt = new Date('2026-12-06T10:24:00Z');
        driverProfileRepo.findOne.mockResolvedValue({ ...mockProfile, verificationStatus, verifiedAt });
        driverVerificationRepo.findOne.mockResolvedValue({ ...mockVerification });
        driverVerificationRepo.find.mockResolvedValue([
          { type: DriverVerificationType.IDENTITY_CARD, status: VerificationStatus.APPROVED },
          { type: DriverVerificationType.DRIVER_LICENSE, status: VerificationStatus.APPROVED },
        ]);

        const result = await service.adminReviewVerification('admin-uuid', {
          verificationId: mockVerification.id!,
          status: VerificationStatus.REJECTED,
          rejectionReason: 'Ảnh bị mờ',
        });

        expect(result.status).toBe(VerificationStatus.REJECTED);
        expect(result.driverProfile.verificationStatus).toBe(VerificationStatus.APPROVED);
        if (verificationStatus === VerificationStatus.APPROVED) {
          expect(driverProfileRepo.update).not.toHaveBeenCalled();
        } else {
          expect(driverProfileRepo.update).toHaveBeenCalledWith(mockProfile.id, {
            verificationStatus: VerificationStatus.APPROVED, verifiedAt, rejectionReason: null,
          });
        }
      },
    );

    it('does not reverse a driver-rights revocation when approving a document', async () => {
      driverProfileRepo.findOne.mockResolvedValue({
        ...mockProfile, verificationStatus: VerificationStatus.REJECTED, noShowStrikeCount: 3,
      });
      driverVerificationRepo.findOne.mockResolvedValue({ ...mockVerification });

      const result = await service.adminReviewVerification('admin-uuid', {
        verificationId: mockVerification.id!, status: VerificationStatus.APPROVED,
      });

      expect(sentNotice().title).toBe('Giấy phép lái xe đã được duyệt');
      expect(result.status).toBe(VerificationStatus.APPROVED);
      expect(result.driverProfile.verificationStatus).toBe(VerificationStatus.REJECTED);
      expect(driverProfileRepo.update).not.toHaveBeenCalled();
    });
  });
  describe('checkLicenseCompatibility', () => {
    it('should return false if driver has no approved licenses', async () => {
      driverVerificationRepo.find.mockResolvedValue([]);
      const isCompat = await service.checkLicenseCompatibility('uuid-driver-1', VehicleType.CAR_4_SEATS);
      expect(isCompat).toBe(false);
      expect(driverVerificationRepo.find).toHaveBeenCalledWith({
        where: { driverProfileId: 'uuid-driver-1', type: DriverVerificationType.DRIVER_LICENSE, status: VerificationStatus.APPROVED },
      });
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

});
