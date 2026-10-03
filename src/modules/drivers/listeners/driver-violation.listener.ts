import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DriverProfile } from '../entities/driver-profile.entity';
import { DriverViolation } from '../entities/driver-violation.entity';
import { ViolationType } from '../enums/violation-type.enum';
import { PenaltyAction } from '../enums/penalty-action.enum';
import { TripNoShowDetectedEvent } from '../../trips/events/trip-no-show.event';
import { TripExpiredEvent } from '../../trips/events/trip-expired.event';

@Injectable()
export class DriverViolationListener {
  private readonly logger = new Logger(DriverViolationListener.name);

  constructor(
    @InjectRepository(DriverProfile)
    private readonly driverProfileRepo: Repository<DriverProfile>,
    @InjectRepository(DriverViolation)
    private readonly driverViolationRepo: Repository<DriverViolation>,
  ) {}

  @OnEvent('trip.no_show')
  async handleTripNoShow(event: TripNoShowDetectedEvent): Promise<void> {
    this.logger.warn(
      `Phát hiện tài xế ${event.driverId} bỏ rơi chuyến đi ${event.tripId} với ${event.passengerIds.length} khách`,
    );

    const profile = await this.driverProfileRepo.findOne({
      where: { userId: event.driverId },
    });

    if (!profile) {
      this.logger.error(`Không tìm thấy driver profile cho userId: ${event.driverId}`);
      return;
    }

    // Tăng lũy kế vi phạm
    profile.noShowStrikeCount = (profile.noShowStrikeCount || 0) + 1;
    const now = new Date();
    let penaltyAction = PenaltyAction.NONE;
    let penaltyUntil: Date | undefined;

    if (profile.noShowStrikeCount === 1) {
      penaltyAction = PenaltyAction.SUSPENDED_24H;
      penaltyUntil = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      profile.suspendedUntil = penaltyUntil;
    } else if (profile.noShowStrikeCount === 2) {
      penaltyAction = PenaltyAction.SUSPENDED_72H;
      penaltyUntil = new Date(now.getTime() + 72 * 60 * 60 * 1000);
      profile.suspendedUntil = penaltyUntil;
    } else {
      penaltyAction = PenaltyAction.REVOKED_DRIVER_LICENSE;
      // Khóa 30 ngày hoặc đợi Admin xét duyệt lại
      penaltyUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      profile.suspendedUntil = penaltyUntil;
    }

    await this.driverProfileRepo.save(profile);

    const violation = this.driverViolationRepo.create({
      driverId: event.driverId,
      tripId: event.tripId,
      violationType: ViolationType.NO_SHOW_WITH_PASSENGERS,
      penaltyAction,
      affectedPassengersCount: event.passengerIds.length,
      penaltyUntil,
    });

    await this.driverViolationRepo.save(violation);
  }

  @OnEvent('trip.expired')
  async handleTripExpired(event: TripExpiredEvent): Promise<void> {
    this.logger.log(
      `Ghi nhận chuyến đi ${event.tripId} của tài xế ${event.driverId} hết hạn không khởi hành (0 khách)`,
    );

    const violation = this.driverViolationRepo.create({
      driverId: event.driverId,
      tripId: event.tripId,
      violationType: ViolationType.EXPIRED_WITHOUT_PASSENGERS,
      penaltyAction: PenaltyAction.NONE,
      affectedPassengersCount: 0,
    });

    await this.driverViolationRepo.save(violation);
  }
}
