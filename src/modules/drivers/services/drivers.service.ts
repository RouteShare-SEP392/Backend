import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { StorageService } from '../../../core/storage/storage.service';
import { DriverProfile } from '../entities/driver-profile.entity';
import { DriverVerification } from '../entities/driver-verification.entity';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';
import { LicenseClass } from '../enums/license-class.enum';
import { DriverVerificationType } from '../enums/driver-verification-type.enum';
import { RegisterDriverProfileInput } from '../dto/register-driver-profile.input';
import { SubmitDriverVerificationInput } from '../dto/submit-driver-verification.input';
import { AdminReviewDriverVerificationInput } from '../dto/admin-review-driver-verification.input';
import { DriverVerificationApprovedEvent } from '../events/driver-verification-approved.event';
import { DriverVerificationRejectedEvent } from '../events/driver-verification-rejected.event';

@Injectable()
export class DriversService {
  private readonly logger = new Logger(DriversService.name);

  constructor(
    @InjectRepository(DriverProfile)
    private readonly driverProfileRepo: Repository<DriverProfile>,
    @InjectRepository(DriverVerification)
    private readonly driverVerificationRepo: Repository<DriverVerification>,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
    private readonly storageService: StorageService,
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

    let verification = this.driverVerificationRepo.create({
      driverProfileId: profile.id,
      type: input.type,
      licenseClass: input.licenseClass,
      documentNumber: cleanNumber,
      frontPhotoUrl: this.storageService.normalizeOwnedKey(input.frontPhotoUrl, userId, input.type),
      backPhotoUrl: input.backPhotoUrl ? this.storageService.normalizeOwnedKey(input.backPhotoUrl, userId, input.type) : undefined,
      status: isAutoApprove ? VerificationStatus.APPROVED : VerificationStatus.PENDING,
      reviewedAt: isAutoApprove ? new Date() : undefined,
    });

    verification = await this.driverVerificationRepo.save(verification);

    if (isAutoApprove) {
      this.logger.log(`⚡ [AUTO_APPROVE_KYC] Auto-approved driver verification ${verification.id} for user ${userId}`);
      await this.checkAndPromoteDriverProfile(profile.id);
      this.eventEmitter.emit(
        'driver.verification.approved',
        new DriverVerificationApprovedEvent(profile.id, userId, verification.type, verification.licenseClass),
      );
    } else {
      if (profile.verificationStatus === VerificationStatus.NOT_SUBMITTED) {
        // Not save(profile): its loaded `verifications` doesn't include the row just
        // created, so TypeORM would orphan it (driver_profile_id = NULL → not-null error).
        await this.driverProfileRepo.update(profile.id, { verificationStatus: VerificationStatus.PENDING });
        profile.verificationStatus = VerificationStatus.PENDING;
      }
    }

    verification.driverProfile = profile;
    return verification;
  }

  async adminReviewVerification(
    adminId: string,
    input: AdminReviewDriverVerificationInput,
  ): Promise<DriverVerification> {
    const verification = await this.driverVerificationRepo.findOne({
      where: { id: input.verificationId },
      relations: ['driverProfile'],
    });

    if (!verification) {
      throw new NotFoundException('Không tìm thấy tài liệu xác thực tài xế yêu cầu.');
    }

    if (input.status === VerificationStatus.REJECTED && !input.rejectionReason) {
      throw new BadRequestException('Vui lòng cung cấp lý do từ chối tài liệu.');
    }

    verification.status = input.status;
    verification.rejectReason = input.status === VerificationStatus.REJECTED ? input.rejectionReason : null;
    verification.reviewedById = adminId;
    verification.reviewedAt = new Date();

    const saved = await this.driverVerificationRepo.save(verification);

    if (input.status === VerificationStatus.APPROVED) {
      await this.checkAndPromoteDriverProfile(verification.driverProfileId);
      this.eventEmitter.emit(
        'driver.verification.approved',
        new DriverVerificationApprovedEvent(
          verification.driverProfileId,
          verification.driverProfile.userId,
          verification.type,
          verification.licenseClass,
        ),
      );
    } else if (input.status === VerificationStatus.REJECTED) {
      this.eventEmitter.emit(
        'driver.verification.rejected',
        new DriverVerificationRejectedEvent(
          verification.driverProfileId,
          verification.driverProfile.userId,
          verification.type,
          input.rejectionReason!,
        ),
      );
    }

    return saved;
  }

  async checkAndPromoteDriverProfile(driverProfileId: string): Promise<boolean> {
    const verifications = await this.driverVerificationRepo.find({
      where: { driverProfileId, status: VerificationStatus.APPROVED },
    });

    const hasIdCard = verifications.some((v) => v.type === DriverVerificationType.IDENTITY_CARD);
    const hasLicense = verifications.some((v) => v.type === DriverVerificationType.DRIVER_LICENSE);

    if (hasIdCard && hasLicense) {
      await this.driverProfileRepo.update(driverProfileId, {
        verificationStatus: VerificationStatus.APPROVED,
        verifiedAt: new Date(),
        rejectionReason: null,
      });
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
