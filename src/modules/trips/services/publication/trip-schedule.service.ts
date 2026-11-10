import { BadRequestException, Injectable } from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { Trip } from "../../entities/trip.entity";
import { TripStatus } from "../../enums/trip-status.enum";
import { scheduleBusyReason } from "../../utils/trip-schedule-conflict";
export const SCHEDULE_CONFLICT_BUFFER_MINUTES = 30;
export interface TripScheduleWindow {
  driverId: string;
  vehicleId: string;
  departureTime: Date;
  estimatedArrivalTime: Date;
}
@Injectable()
export class TripScheduleService {
  /** Acquire before profile/vehicle locks. Edit paths acquire this before the trip lock. */
  async lockResources(
    manager: EntityManager,
    driverId: string,
    vehicleIds: readonly string[],
  ): Promise<void> {
    const keys = [
      `trip-schedule:driver:${driverId}`,
      ...[...new Set(vehicleIds)]
        .sort()
        .map((id) => `trip-schedule:vehicle:${id}`),
    ];
    for (const key of keys) {
      await manager.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [key],
      );
    }
  }
  async assertNoConflict(
    manager: EntityManager | DataSource,
    schedule: TripScheduleWindow,
    excludeTripId?: string,
  ): Promise<void> {
    const { driverId, vehicleId, departureTime, estimatedArrivalTime } =
      schedule;
    const buffer = SCHEDULE_CONFLICT_BUFFER_MINUTES * 60000;
    const query = manager
      .getRepository(Trip)
      .createQueryBuilder("trip")
      .where("(trip.driverId = :driverId OR trip.vehicleId = :vehicleId)", {
        driverId,
        vehicleId,
      })
      .andWhere("trip.status IN (:...activeStatuses)", {
        activeStatuses: [TripStatus.PUBLISHED, TripStatus.IN_PROGRESS],
      })
      .andWhere("trip.departureTime <= :windowEnd", {
        windowEnd: new Date(estimatedArrivalTime.getTime() + buffer),
      })
      .andWhere("trip.estimatedArrivalTime >= :windowStart", {
        windowStart: new Date(departureTime.getTime() - buffer),
      });
    if (excludeTripId)
      query.andWhere("trip.id != :excludeTripId", { excludeTripId });
    const conflict = await query.getOne();
    if (conflict)
      throw new BadRequestException(
        scheduleBusyReason(
          conflict.departureTime,
          conflict.estimatedArrivalTime,
        ),
      );
  }
}
