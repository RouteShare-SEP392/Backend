import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { DriverProfile } from '../entities/driver-profile.entity';
import { DriverViolation } from '../entities/driver-violation.entity';
import { ViolationType } from '../enums/violation-type.enum';
import { PenaltyAction } from '../enums/penalty-action.enum';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { TripNoShowDetectedEvent } from '../../trips/events/trip-no-show.event';
import { TripExpiredEvent } from '../../trips/events/trip-expired.event';

// Domain writes are performed with the caller's transaction manager.
@Injectable()
export class DriverViolationService {
  constructor(private readonly dataSource: DataSource) {}
  async recordNoShow(manager: EntityManager, event: TripNoShowDetectedEvent): Promise<void> {
    const profile = await manager.findOne(DriverProfile, {
      where: { userId: event.driverId }, lock: { mode: 'pessimistic_write' },
    });
    if (!profile) throw new Error('Không tìm thấy hồ sơ tài xế.');
    if (await manager.findOne(DriverViolation, {
      where: { tripId: event.tripId, violationType: ViolationType.NO_SHOW_WITH_PASSENGERS },
    })) return;
    profile.noShowStrikeCount += 1;
    let penaltyAction: PenaltyAction;
    let penaltyUntil: Date | undefined;
    if (profile.noShowStrikeCount < 3) {
      const hours = profile.noShowStrikeCount === 1 ? 24 : 72;
      penaltyAction = hours === 24 ? PenaltyAction.SUSPENDED_24H : PenaltyAction.SUSPENDED_72H;
      penaltyUntil = new Date(Date.now() + hours * 3600000);
      if (!profile.suspendedUntil || profile.suspendedUntil < penaltyUntil) profile.suspendedUntil = penaltyUntil;
    } else {
      penaltyAction = PenaltyAction.REVOKED_DRIVER_LICENSE;
      profile.verificationStatus = VerificationStatus.REJECTED;
      profile.rejectionReason = 'Quyền tài xế bị thu hồi do không khởi hành. Cần quản trị viên xét duyệt lại.';
    }
    await manager.save(DriverProfile, profile);
    await manager.save(DriverViolation, manager.create(DriverViolation, {
      driverId: event.driverId, tripId: event.tripId,
      violationType: ViolationType.NO_SHOW_WITH_PASSENGERS,
      penaltyAction, penaltyUntil, affectedPassengersCount: event.passengerIds.length,
    }));
  }
  async recordExpiry(manager: EntityManager, event: TripExpiredEvent): Promise<void> {
    if (await manager.findOne(DriverViolation, {
      where: { tripId: event.tripId, violationType: ViolationType.EXPIRED_WITHOUT_PASSENGERS },
    })) return;
    await manager.save(DriverViolation, manager.create(DriverViolation, {
      driverId: event.driverId, tripId: event.tripId,
      violationType: ViolationType.EXPIRED_WITHOUT_PASSENGERS,
      penaltyAction: PenaltyAction.NONE, affectedPassengersCount: 0,
    }));
  }
  async handleTripNoShow(event: TripNoShowDetectedEvent): Promise<void> {
    await this.dataSource.transaction(manager => this.recordNoShow(manager, event));
  }
  async handleTripExpired(event: TripExpiredEvent): Promise<void> {
    await this.dataSource.transaction(manager => this.recordExpiry(manager, event));
  }
}
