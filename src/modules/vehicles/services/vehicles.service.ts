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
import { StorageService } from '../../../core/storage/storage.service';
import { Vehicle } from '../entities/vehicle.entity';
import { VehicleVerification } from '../entities/vehicle-verification.entity';
import { DriverProfile } from '../../drivers/entities/driver-profile.entity';
import { vehicleDocumentNotice } from '../../drivers/document-review-notice';
import { NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';
import { DriversService } from '../../drivers/services/drivers.service';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { VehicleType } from '../enums/vehicle-type.enum';
import { CreateVehicleInput } from '../dto/create-vehicle.input';
import { SubmitVehicleVerificationInput } from '../dto/submit-vehicle-verification.input';
import { AdminReviewVehicleVerificationInput } from '../dto/admin-review-vehicle-verification.input';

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
    private readonly driversService: DriversService,
    private readonly configService: ConfigService,
    private readonly storageService: StorageService,
    private readonly delivery: NotificationDeliveryService,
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

    if (!await this.driversService.checkLicenseCompatibility(profile.id, input.vehicleType)) {
      throw new BadRequestException('Bạn cần giấy phép lái xe đã được duyệt và phù hợp với loại xe.');
    }
    if (input.vehicleType === VehicleType.MOTORBIKE && input.seatCapacity !== 2) {
      throw new BadRequestException('Xe máy phải có 2 chỗ, tính cả tài xế.');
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
      const isCompatible = await this.driversService.checkLicenseCompatibility(profile.id, vehicle.vehicleType);
      if (isCompatible) {
        vehicle.verificationStatus = VerificationStatus.APPROVED;
        vehicle.verifiedAt = new Date();
        await this.vehicleRepo.save(vehicle);
      } else {
        vehicle.verificationStatus = VerificationStatus.PENDING;
        await this.vehicleRepo.save(vehicle);
        this.logger.warn(`⚠️ [AUTO_APPROVE_KYC] Vehicle ${vehicle.id} pending: Driver lacks compatible approved license.`);
      }
    } else {
      if (
        vehicle.verificationStatus === VerificationStatus.NOT_SUBMITTED ||
        vehicle.verificationStatus === VerificationStatus.REJECTED
      ) {
        vehicle.verificationStatus = VerificationStatus.PENDING;
        vehicle.rejectReason = null;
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
    if (input.status !== VerificationStatus.APPROVED && input.status !== VerificationStatus.REJECTED) {
      throw new BadRequestException('Trạng thái xét duyệt không hợp lệ.');
    }
    const rejectionReason = input.rejectionReason?.trim();
    if (input.status === VerificationStatus.REJECTED && !rejectionReason) {
      throw new BadRequestException('Vui lòng cung cấp lý do từ chối hồ sơ.');
    }

    const { saved, notices } = await this.vehicleVerificationRepo.manager.transaction(async (manager) => {
      const documents = manager.getRepository(VehicleVerification);
      const verification = await documents.findOne({
        where: { id: input.verificationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!verification) throw new NotFoundException('Không tìm thấy tài liệu đăng ký phương tiện.');
      if (verification.status !== VerificationStatus.PENDING) {
        throw new ConflictException('Hồ sơ đã được xử lý. Vui lòng tải lại hàng chờ.');
      }

      const parents = manager.getRepository(Vehicle);
      const vehicle = await parents.findOne({
        where: { id: verification.vehicleId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!vehicle) throw new NotFoundException('Không tìm thấy hồ sơ liên quan.');
      verification.vehicle = vehicle;
      if (input.status === VerificationStatus.APPROVED &&
          !await this.driversService.checkLicenseCompatibility(vehicle.driverProfileId, vehicle.vehicleType)) {
        throw new BadRequestException(
          vehicle.vehicleType === VehicleType.MOTORBIKE
            ? 'Tài xế chưa có Giấy phép lái xe máy (A1/A2/A) được duyệt để phê duyệt phương tiện này.'
            : 'Tài xế chưa có Giấy phép lái xe ô tô (B1/B2/B/C/D/E) được duyệt để phê duyệt phương tiện này.',
        );
      }

      verification.status = input.status;
      verification.rejectReason = input.status === VerificationStatus.REJECTED ? rejectionReason : null;
      verification.reviewedById = adminId;
      verification.reviewedAt = new Date();
      const saved = await documents.save(verification);

      vehicle.verificationStatus = input.status;
      vehicle.rejectReason = input.status === VerificationStatus.REJECTED ? rejectionReason : null;
      if (input.status === VerificationStatus.APPROVED) vehicle.verifiedAt = verification.reviewedAt;
      await parents.save(vehicle);
      const owner = await manager.getRepository(DriverProfile).findOneOrFail({ where: { id: vehicle.driverProfileId } });
      const notices = await this.delivery.persist(manager,
        vehicleDocumentNotice(owner, vehicle.plateNumber, verification.rejectReason ?? null));
      return { saved, notices };
    });
    await this.delivery.enqueueCreated(notices).catch(() => {
      // The persisted push outbox retries delivery independently of the decision.
    });
    return saved;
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

    const isCompatible = await this.driversService.checkLicenseCompatibility(driverProfileId, vehicle.vehicleType);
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
