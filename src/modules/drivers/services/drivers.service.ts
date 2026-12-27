import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { StorageService } from '../../../core/storage/storage.service';
import { NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';
import { driverDocumentNotice } from '../document-review-notice';
import { DriverProfile } from '../entities/driver-profile.entity';
import { DriverVerification } from '../entities/driver-verification.entity';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';
import { LicenseClass } from '../enums/license-class.enum';
import { DriverVerificationType } from '../enums/driver-verification-type.enum';
import { RegisterDriverProfileInput } from '../dto/register-driver-profile.input';
import { SubmitDriverVerificationInput } from '../dto/submit-driver-verification.input';
import { AdminReviewDriverVerificationInput } from '../dto/admin-review-driver-verification.input';

@Injectable()
export class DriversService {
  constructor(
    @InjectRepository(DriverProfile)
    private readonly driverProfileRepo: Repository<DriverProfile>,
    @InjectRepository(DriverVerification)
    private readonly driverVerificationRepo: Repository<DriverVerification>,
    private readonly configService: ConfigService,
    private readonly storageService: StorageService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  async getProfileByUserId(userId: string): Promise<DriverProfile | null> {
    return this.driverProfileRepo.findOne({
      where: { userId },
      relations: ['verifications', 'vehicles'],
    });
  }

  async getOrCreateProfile(userId: string, input?: RegisterDriverProfileInput): Promise<DriverProfile> {
    let profile = await this.driverProfileRepo.findOne({
      where: { userId },
      relations: ['verifications', 'vehicles'],
    });

    if (!profile) {
      profile = this.driverProfileRepo.create({
        userId,
        bio: input?.bio,
        experienceYears: input?.experienceYears ?? 0,
        verificationStatus: VerificationStatus.NOT_SUBMITTED,
      });
      profile = await this.driverProfileRepo.save(profile);
    } else if (input) {
      // update() instead of save(): `profile` carries loaded relations, and saving
      // a stale `verifications` array makes TypeORM null out the missing children.
      const changes: Partial<DriverProfile> = {};
      if (input.bio !== undefined) changes.bio = input.bio;
      if (input.experienceYears !== undefined) changes.experienceYears = input.experienceYears;
      if (Object.keys(changes).length > 0) {
        await this.driverProfileRepo.update(profile.id, changes);
        Object.assign(profile, changes);
      }
    }

    return profile;
  }

  async submitVerification(userId: string, input: SubmitDriverVerificationInput): Promise<DriverVerification> {
    const cleanNumber = input.documentNumber.trim().replace(/\s/g, '');

    if (input.type === DriverVerificationType.IDENTITY_CARD) {
      if (!/^\d{12}$/.test(cleanNumber) || /^(\d)\1{11}$/.test(cleanNumber)) {
        throw new BadRequestException('Số Căn cước công dân phải bao gồm đúng 12 chữ số hợp lệ.');
      }
    } else if (input.type === DriverVerificationType.DRIVER_LICENSE) {
      if (!input.licenseClass) {
        throw new BadRequestException('Bắt buộc chọn Hạng giấy phép lái xe khi nộp GPLX.');
      }
      if (!/^\d{9,12}$/.test(cleanNumber) || /^(\d)\1{8,}$/.test(cleanNumber)) {
        throw new BadRequestException('Số Giấy phép lái xe phải gồm từ 9 đến 12 chữ số hợp lệ.');
      }
    }

    const profile = await this.getOrCreateProfile(userId);

    const isAutoApprove =
      this.configService.get<string>('AUTO_APPROVE_KYC') === 'true' &&
      this.configService.get<string>('NODE_ENV') !== 'production';

    const submission = {
      driverProfileId: profile.id,
      type: input.type,
      licenseClass: input.licenseClass,
      documentNumber: cleanNumber,
      frontPhotoUrl: this.storageService.normalizeOwnedKey(input.frontPhotoUrl, userId, input.type),
      backPhotoUrl: input.backPhotoUrl ? this.storageService.normalizeOwnedKey(input.backPhotoUrl, userId, input.type) : undefined,
      status: isAutoApprove ? VerificationStatus.APPROVED : VerificationStatus.PENDING,
      reviewedAt: isAutoApprove ? new Date() : undefined,
    };

    return this.driverVerificationRepo.manager.transaction(async (manager) => {
      const profiles = manager.getRepository(DriverProfile);
      const lockedProfile = await profiles.findOne({
        where: { id: profile.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedProfile) throw new NotFoundException('Không tìm thấy hồ sơ liên quan.');

      const documents = manager.getRepository(DriverVerification);
      const verification = await documents.save(documents.create(submission));

      if (lockedProfile.noShowStrikeCount < 3) {
        if (isAutoApprove) {
          await this.checkAndPromoteDriverProfile(lockedProfile, manager);
        } else if (
          lockedProfile.verificationStatus === VerificationStatus.NOT_SUBMITTED ||
          lockedProfile.verificationStatus === VerificationStatus.REJECTED
        ) {
          const pending = {
            verificationStatus: VerificationStatus.PENDING,
            rejectionReason: null,
          };
          await profiles.update(lockedProfile.id, pending);
          Object.assign(lockedProfile, pending);
        }
      }

      verification.driverProfile = lockedProfile;
      return verification;
    });
  }

  async adminReviewVerification(
    adminId: string,
    input: AdminReviewDriverVerificationInput,
  ): Promise<DriverVerification> {
    if (input.status !== VerificationStatus.APPROVED && input.status !== VerificationStatus.REJECTED) {
      throw new BadRequestException('Trạng thái xét duyệt không hợp lệ.');
    }
    const rejectionReason = input.rejectionReason?.trim();
    if (input.status === VerificationStatus.REJECTED && !rejectionReason) {
      throw new BadRequestException('Vui lòng cung cấp lý do từ chối hồ sơ.');
    }

    const { saved, notices } = await this.driverVerificationRepo.manager.transaction(async (manager) => {
      const documents = manager.getRepository(DriverVerification);
      const verification = await documents.findOne({
        where: { id: input.verificationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!verification) throw new NotFoundException('Không tìm thấy tài liệu xác thực tài xế yêu cầu.');
      if (verification.status !== VerificationStatus.PENDING) {
        throw new ConflictException('Hồ sơ đã được xử lý. Vui lòng tải lại hàng chờ.');
      }

      const parents = manager.getRepository(DriverProfile);
      const driverProfile = await parents.findOne({
        where: { id: verification.driverProfileId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!driverProfile) throw new NotFoundException('Không tìm thấy hồ sơ liên quan.');
      verification.driverProfile = driverProfile;

      verification.status = input.status;
      verification.rejectReason = input.status === VerificationStatus.REJECTED ? rejectionReason : null;
      verification.reviewedById = adminId;
      verification.reviewedAt = new Date();
      const saved = await documents.save(verification);

      const previousStatus = driverProfile.verificationStatus;
      // A document decision must not reverse a driver-rights revocation.
      const rightsRevoked = driverProfile.noShowStrikeCount >= 3;
      const profileApproved = !rightsRevoked && await this.checkAndPromoteDriverProfile(driverProfile, manager);

      if (!rightsRevoked && !profileApproved && input.status === VerificationStatus.REJECTED) {
        driverProfile.verificationStatus = VerificationStatus.REJECTED;
        driverProfile.rejectionReason = rejectionReason ?? null;
        await parents.update(driverProfile.id, {
          verificationStatus: driverProfile.verificationStatus,
          rejectionReason: driverProfile.rejectionReason,
        });
      }
      const notices = await this.delivery.persist(manager, driverDocumentNotice(driverProfile, verification.type,
        verification.rejectReason ?? null, profileApproved && previousStatus !== VerificationStatus.APPROVED));
      return { saved, notices };
    });
    await this.delivery.enqueueCreated(notices).catch(() => {
      // The persisted push outbox retries delivery independently of the decision.
    });
    return saved;
  }

  private async checkAndPromoteDriverProfile(profile: DriverProfile, manager: EntityManager): Promise<boolean> {
    const documents = manager.getRepository(DriverVerification);
    const profiles = manager.getRepository(DriverProfile);
    const verifications = await documents.find({
      where: { driverProfileId: profile.id, status: VerificationStatus.APPROVED },
    });

    const hasIdCard = verifications.some((v) => v.type === DriverVerificationType.IDENTITY_CARD);
    const hasLicense = verifications.some((v) => v.type === DriverVerificationType.DRIVER_LICENSE);

    if (hasIdCard && hasLicense) {
      if (profile.verificationStatus !== VerificationStatus.APPROVED) {
        const approval = {
          verificationStatus: VerificationStatus.APPROVED,
          verifiedAt: profile.verifiedAt ?? new Date(),
          rejectionReason: null,
        };
        await profiles.update(profile.id, approval);
        Object.assign(profile, approval);
      }
      return true;
    }

    return false;
  }

  async checkLicenseCompatibility(driverProfileId: string, vehicleType: VehicleType): Promise<boolean> {
    const approvedLicenses = await this.driverVerificationRepo.find({
      where: {
        driverProfileId,
        type: DriverVerificationType.DRIVER_LICENSE,
        status: VerificationStatus.APPROVED,
      },
    });

    if (approvedLicenses.length === 0) return false;

    if (vehicleType === VehicleType.MOTORBIKE) {
      const motorbikeClasses = [LicenseClass.A1, LicenseClass.A2, LicenseClass.A];
      return approvedLicenses.some((l) => l.licenseClass && motorbikeClasses.includes(l.licenseClass));
    }

    // Car 4 or 7 seats
    const carClasses = [
      LicenseClass.B1,
      LicenseClass.B2,
      LicenseClass.B,
      LicenseClass.C,
      LicenseClass.D,
      LicenseClass.E,
    ];
    return approvedLicenses.some((l) => l.licenseClass && carClasses.includes(l.licenseClass));
  }

  async getPendingVerifications(): Promise<DriverVerification[]> {
    return this.driverVerificationRepo.find({
      where: { status: VerificationStatus.PENDING },
      relations: ['driverProfile', 'driverProfile.user'],
      order: { createdAt: 'ASC' },
    });
  }
}
