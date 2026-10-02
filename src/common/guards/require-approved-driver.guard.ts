import { CanActivate, ExecutionContext, Injectable, ForbiddenException } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DriverProfile } from '../../modules/drivers/entities/driver-profile.entity';
import { Vehicle } from '../../modules/vehicles/entities/vehicle.entity';
import { VerificationStatus } from '../enums/verification-status.enum';

@Injectable()
export class RequireApprovedDriverGuard implements CanActivate {
  constructor(
    @InjectRepository(DriverProfile)
    private readonly driverProfileRepo: Repository<DriverProfile>,
    @InjectRepository(Vehicle)
    private readonly vehicleRepo: Repository<Vehicle>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const gqlContext = GqlExecutionContext.create(context);
    const req = gqlContext.getContext().req;
    const user = req?.user;
    const userId = user?.id || user?.userId;

    if (!user || !userId) {
      throw new ForbiddenException('Yêu cầu đăng nhập để thực hiện hành động này.');
    }

    const driverProfile = await this.driverProfileRepo.findOne({
      where: { userId },
    });

    if (!driverProfile || driverProfile.verificationStatus !== VerificationStatus.APPROVED) {
      throw new ForbiddenException('Bạn chưa hoàn tất xác thực hồ sơ tài xế (CCCD & GPLX) để thực hiện hành động này.');
    }

    if (driverProfile.suspendedUntil && new Date(driverProfile.suspendedUntil) > new Date()) {
      const suspendedUntilStr = new Date(driverProfile.suspendedUntil).toLocaleString('vi-VN');
      throw new ForbiddenException(
        `Tài khoản tài xế của bạn đang bị tạm khóa quyền tạo chuyến đến ${suspendedUntilStr} do vi phạm quy chế hoạt động.`,
      );
    }

    const approvedVehicle = await this.vehicleRepo.findOne({
      where: {
        driverProfileId: driverProfile.id,
        verificationStatus: VerificationStatus.APPROVED,
        isActive: true,
      },
    });

    if (!approvedVehicle) {
      throw new ForbiddenException(
        'Bạn cần có ít nhất một phương tiện đã được duyệt (APPROVED) và đang hoạt động để đăng chuyến.',
      );
    }

    // Attach driverProfile and primaryVehicle to request for downstream service access
    req.driverProfile = driverProfile;
    req.primaryVehicle = approvedVehicle;

    return true;
  }
}
