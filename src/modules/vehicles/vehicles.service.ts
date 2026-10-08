import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { StorageService } from '../../core/storage/storage.service';
import { Vehicle } from './entities/vehicle.entity';
import { VehicleVerification } from './entities/vehicle-verification.entity';
import { DriverProfile } from '../drivers/entities/driver-profile.entity';
import { DriverVerification } from '../drivers/entities/driver-verification.entity';
import { VerificationStatus } from '../../common/enums/verification-status.enum';
import { VehicleType } from './enums/vehicle-type.enum';
import { DriverVerificationType } from '../drivers/enums/driver-verification-type.enum';
import { LicenseClass } from '../drivers/enums/license-class.enum';
import { CreateVehicleInput } from './dto/create-vehicle.input';
import { SubmitVehicleVerificationInput } from './dto/submit-vehicle-verification.input';
import { AdminReviewVehicleVerificationInput } from './dto/admin-review-vehicle-verification.input';
import { VehicleVerificationApprovedEvent } from './events/vehicle-verification-approved.event';
import { VehicleVerificationRejectedEvent } from './events/vehicle-verification-rejected.event';

@Injectable()
export class VehiclesService {
  private readonly logger = new Logger(VehiclesService.name);

  constructor(
    @InjectRepository(Vehicle)
    private readonly vehicleRepo: Repository<Vehicle>,
    @InjectRepository(VehicleVerification)
    private readonly vehicleVerificationRepo: Repository<VehicleVerification>,
    @InjectRepository(DriverProfile)
    private readonly driverProfileRepo: Repository<DriverProfile>,
    @InjectRepository(DriverVerification)
    private readonly driverVerificationRepo: Repository<DriverVerification>,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
    private readonly storageService: StorageService,
  ) {}

  private cleanPlateNumber(plate: string): string {
    return plate.trim().toUpperCase().replace(/[\s.-]/g, '');
  }

  async createVehicle(userId: string, input: CreateVehicleInput): Promise<Vehicle> {
    const profile = await this.driverProfileRepo.findOne({ where: { userId } });
    if (!profile) {
      throw new BadRequestException('Bạn cần đăng ký hồ sơ tài xế trước khi thêm phương tiện.');
    }

    const cleanPlate = this.cleanPlateNumber(input.plateNumber);
    const existing = await this.vehicleRepo.findOne({ where: { plateNumber: cleanPlate } });
    if (existing) {
      throw new ConflictException('Biển số xe này đã được đăng ký trên hệ thống.');
    }

    const vehicle = this.vehicleRepo.create({
      driverProfileId: profile.id,
      driverProfile: profile,
      make: input.make.trim(),
      model: input.model.trim(),
      year: input.year,
      color: input.color.trim(),
      plateNumber: cleanPlate,
      vehicleType: input.vehicleType,
      seatCapacity: input.seatCapacity,
      photoUrl: input.photoUrl ? this.storageService.normalizeOwnedKey(input.photoUrl, userId, 'VEHICLE_PHOTO') : undefined,
      comfortFeatures: input.comfortFeatures || [],
      verificationStatus: VerificationStatus.NOT_SUBMITTED,
      isActive: true,
    });

    return this.vehicleRepo.save(vehicle);
  }

  async getVehiclesByUserId(userId: string): Promise<Vehicle[]> {
    const profile = await this.driverProfileRepo.findOne({ where: { userId } });
    if (!profile) return [];

    return this.vehicleRepo.find({
      where: { driverProfileId: profile.id },
      relations: ['verifications', 'driverProfile'],
      order: { createdAt: 'DESC' },
    });
  }

  async submitVerification(userId: string, input: SubmitVehicleVerificationInput): Promise<VehicleVerification> {
    const profile = await this.driverProfileRepo.findOne({ where: { userId } });
    if (!profile) {
      throw new BadRequestException('Không tìm thấy thông tin hồ sơ tài xế.');
    }

    const vehicle = await this.vehicleRepo.findOne({
      where: { id: input.vehicleId, driverProfileId: profile.id },
    });

    if (!vehicle) {
      throw new NotFoundException('Phương tiện không tồn tại hoặc không thuộc sở hữu của bạn.');
    }

    const isAutoApprove =
      this.configService.get<string>('AUTO_APPROVE_KYC') === 'true' &&
      this.configService.get<string>('NODE_ENV') !== 'production';

    let verification = this.vehicleVerificationRepo.create({
      vehicleId: vehicle.id,
      documentType: input.documentType,
      documentNumber: input.documentNumber.trim(),
      frontPhotoUrl: this.storageService.normalizeOwnedKey(input.frontPhotoUrl, userId, 'VEHICLE_REGISTRATION'),
      backPhotoUrl: input.backPhotoUrl ? this.storageService.normalizeOwnedKey(input.backPhotoUrl, userId, 'VEHICLE_REGISTRATION') : undefined,
      status: isAutoApprove ? VerificationStatus.APPROVED : VerificationStatus.PENDING,
      reviewedAt: isAutoApprove ? new Date() : undefined,
    });

    verification = await this.vehicleVerificationRepo.save(verification);

    if (isAutoApprove) {
      const isCompatible = await this.checkLicenseCompatibility(profile.id, vehicle.vehicleType);
      if (isCompatible) {
        vehicle.verificationStatus = VerificationStatus.APPROVED;
        vehicle.verifiedAt = new Date();
        await this.vehicleRepo.save(vehicle);
        this.eventEmitter.emit(
          'vehicle.verification.approved',
          new VehicleVerificationApprovedEvent(vehicle.id, profile.id, vehicle.vehicleType, vehicle.plateNumber),
        );
      } else {
        vehicle.verificationStatus = VerificationStatus.PENDING;
        await this.vehicleRepo.save(vehicle);
        this.logger.warn(`⚠️ [AUTO_APPROVE_KYC] Vehicle ${vehicle.id} pending: Driver lacks compatible approved license.`);
      }
    } else {
      if (vehicle.verificationStatus === VerificationStatus.NOT_SUBMITTED) {
        vehicle.verificationStatus = VerificationStatus.PENDING;
        await this.vehicleRepo.save(vehicle);
      }
    }

    vehicle.driverProfile = profile;
    verification.vehicle = vehicle;
    return verification;
  }

  async adminReviewVerification(
    adminId: string,
    input: AdminReviewVehicleVerificationInput,
  ): Promise<VehicleVerification> {
    const verification = await this.vehicleVerificationRepo.findOne({
      where: { id: input.verificationId },
      relations: ['vehicle', 'vehicle.driverProfile'],
    });

    if (!verification) {
      throw new NotFoundException('Không tìm thấy tài liệu đăng ký phương tiện.');
    }

    if (input.status === VerificationStatus.REJECTED && !input.rejectionReason) {
      throw new BadRequestException('Vui lòng cung cấp lý do từ chối hồ sơ phương tiện.');
    }

    const vehicle = verification.vehicle;
    verification.status = input.status;
    verification.rejectReason = input.status === VerificationStatus.REJECTED ? input.rejectionReason : null;
    verification.reviewedById = adminId;
    verification.reviewedAt = new Date();

    const saved = await this.vehicleVerificationRepo.save(verification);

    if (input.status === VerificationStatus.APPROVED) {
      // 2-Layer License Compatibility Check
      const isCompatible = await this.checkLicenseCompatibility(vehicle.driverProfileId, vehicle.vehicleType);
      if (!isCompatible) {
        throw new BadRequestException(
          vehicle.vehicleType === VehicleType.MOTORBIKE
            ? 'Tài xế chưa có Giấy phép lái xe máy (A1/A2/A) được duyệt để phê duyệt phương tiện này.'
            : 'Tài xế chưa có Giấy phép lái xe ô tô (B1/B2/B/C/D/E) được duyệt để phê duyệt phương tiện này.',
        );
      }

      vehicle.verificationStatus = VerificationStatus.APPROVED;
      vehicle.verifiedAt = new Date();
      vehicle.rejectReason = null;
      await this.vehicleRepo.save(vehicle);

      this.eventEmitter.emit(
        'vehicle.verification.approved',
        new VehicleVerificationApprovedEvent(vehicle.id, vehicle.driverProfileId, vehicle.vehicleType, vehicle.plateNumber),
      );
    } else if (input.status === VerificationStatus.REJECTED) {
      vehicle.verificationStatus = VerificationStatus.REJECTED;
      vehicle.rejectReason = input.rejectionReason;
      await this.vehicleRepo.save(vehicle);

      this.eventEmitter.emit(
        'vehicle.verification.rejected',
        new VehicleVerificationRejectedEvent(vehicle.id, vehicle.driverProfileId, input.rejectionReason!),
      );
    }

    return saved;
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

  async validateVehicleDriverCompatibility(driverProfileId: string, vehicleId: string): Promise<Vehicle> {
    const vehicle = await this.vehicleRepo.findOne({
      where: { id: vehicleId, driverProfileId },
    });

    if (!vehicle) {
      throw new NotFoundException('Phương tiện không tồn tại hoặc không thuộc sở hữu của bạn.');
    }

    if (vehicle.verificationStatus !== VerificationStatus.APPROVED) {
      throw new ForbiddenException('Phương tiện này chưa được phê duyệt để tạo chuyến.');
    }

    if (!vehicle.isActive) {
      throw new BadRequestException('Phương tiện này hiện đang ở trạng thái ngừng hoạt động.');
    }

    const isCompatible = await this.checkLicenseCompatibility(driverProfileId, vehicle.vehicleType);
    if (!isCompatible) {
      throw new ForbiddenException(
        vehicle.vehicleType === VehicleType.MOTORBIKE
          ? 'Bạn không có bằng lái xe máy (A1/A2/A) hợp lệ để thực hiện chuyến đi này.'
          : 'Bạn không có bằng lái xe ô tô (B1/B2/B/C/D/E) hợp lệ để thực hiện chuyến đi này.',
      );
    }

    return vehicle;
  }

  async toggleVehicleActive(userId: string, vehicleId: string): Promise<Vehicle> {
    const profile = await this.driverProfileRepo.findOne({ where: { userId } });
    if (!profile) throw new BadRequestException('Không tìm thấy hồ sơ tài xế.');

    const vehicle = await this.vehicleRepo.findOne({
      where: { id: vehicleId, driverProfileId: profile.id },
    });

    if (!vehicle) throw new NotFoundException('Phương tiện không tồn tại.');

    vehicle.driverProfile = profile;
    vehicle.isActive = !vehicle.isActive;
    return this.vehicleRepo.save(vehicle);
  }

  async getPendingVerifications(): Promise<VehicleVerification[]> {
    return this.vehicleVerificationRepo.find({
      where: { status: VerificationStatus.PENDING },
      relations: ['vehicle', 'vehicle.driverProfile', 'vehicle.driverProfile.user'],
      order: { createdAt: 'ASC' },
    });
  }

  async findVehicleById(vehicleId: string): Promise<Vehicle | null> {
    return this.vehicleRepo.findOne({
      where: { id: vehicleId },
      relations: ['driverProfile'],
    });
  }
}
