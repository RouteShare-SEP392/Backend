import { withMeetingPolicy } from './publication/meeting-policy';
import { DRIVER_RECEIPT_BOOKINGS, DRIVER_RECEIPT_TOTALS } from "../../bookings/engines/driver-receipt-totals";
import { TripLifecycleSchedulerService } from "./lifecycle/trip-lifecycle-scheduler.service";
import { attachRecurringTripTags } from './recurring/recurring-trip-tags';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  HttpException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { DataSource, EntityManager, In, LessThan, MoreThan } from "typeorm";
import { CreateTripInput } from "../dto/create-trip.input";
import { Vehicle } from "../../vehicles/entities/vehicle.entity";
import { Trip } from "../entities/trip.entity";
import { TripStatus } from "../enums/trip-status.enum";

import { PreparedTrip, TripPublicationService } from "./publication/trip-publication.service";
import { TripScheduleService } from "./publication/trip-schedule.service";

@Injectable()
export class TripsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly publication: TripPublicationService,
    private readonly schedule: TripScheduleService,
    @Optional()
    private readonly lifecycle?: TripLifecycleSchedulerService,
  ) {}
  async createTrip(driverId: string, input: CreateTripInput): Promise<Trip> {
    const prepared = await this.publication.prepare(driverId, withMeetingPolicy(input));
    let trip: Trip;
    try {
      trip = await this.dataSource.transaction((manager) =>
        this.publication.write(manager, driverId, prepared),
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        "Không thể lưu chuyến đi. Vui lòng thử lại sau.",
      );
    }
    await this.lifecycle?.scheduleTripLifecycleJobs(trip, driverId);
    return trip;
  }
  async prepareTripForConfirmation(driverId: string, input: CreateTripInput) {
    const prepared = await this.publication.prepare(driverId, withMeetingPolicy(input));
    await this.dataSource.transaction((manager) =>
      this.publication.assertReady(manager, driverId, prepared),
    );
    return prepared;
  }

  findConfirmedTrip(driverId: string, tripId: string) {
    return this.dataSource.getRepository(Trip).findOneBy({ id: tripId, driverId });
  }

  async confirmPreparedTrip(driverId: string, tripId: string, prepared: PreparedTrip) {
    const result = await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`assistant-trip:${tripId}`]);
      const existing = await manager.findOneBy(Trip, { id: tripId, driverId });
      if (existing) return { trip: existing, created: false };
      const trip = await this.publication.write(manager, driverId, prepared, undefined, 'NEW', tripId);
      return { trip, created: true };
    });
    if (result.created) await this.lifecycle?.scheduleTripLifecycleJobs(result.trip, driverId);
    return result.trip;
  }
  async previewScheduleConflict(driverId: string, vehicleId: string, departure: Date, arrival: Date): Promise<string | null> {
    if (arrival <= departure) throw new BadRequestException("Giờ đến dự kiến phải sau giờ xuất phát.");
    const vehicle = await this.dataSource.getRepository(Vehicle).findOne({
      where: { id: vehicleId, driverProfile: { userId: driverId } },
    });
    if (!vehicle) throw new ForbiddenException("Bạn không sở hữu phương tiện này.");
    try {
      await this.validateNoScheduleConflict(driverId, vehicleId, departure, arrival);
      return null;
    } catch (error) {
      if (error instanceof BadRequestException) return error.message;
      throw error;
    }
  }
  async validateNoScheduleConflict(
    driverId: string,
    vehicleId: string,
    departureTime: Date,
    estimatedArrivalTime: Date,
    manager: EntityManager | DataSource = this.dataSource,
  ): Promise<void> {
    return this.schedule.assertNoConflict(manager, {
      bufferMinutes: (await this.publication.getPolicy(manager === this.dataSource ? undefined : manager as EntityManager)).scheduleConflictBufferMinutes,
      driverId,
      vehicleId,
      departureTime,
      estimatedArrivalTime,
    });
  }
  async driverTripHistory(
    driverId: string,
    after: { departureTime: string; id: string } | undefined,
    take: number,
  ): Promise<Trip[]> {
    const scope = { driverId, status: In([TripStatus.COMPLETED, TripStatus.CANCELLED, TripStatus.EXPIRED]) };
    const departure = after && new Date(after.departureTime);
    const trips = await this.dataSource.getRepository(Trip).find({
      where: after && departure
        ? [
            { ...scope, departureTime: LessThan(departure) },
            { ...scope, departureTime: departure, id: LessThan(after.id) },
          ]
        : scope,
      relations: ["stops"],
      order: { departureTime: "DESC", id: "DESC" },
      take,
    });
    await attachRecurringTripTags(this.dataSource, trips);
    return trips;
  }

  async upcomingPublishedTrips(
    driverId: string,
    after: { departureTime: string; id: string } | undefined,
    take: number,
  ): Promise<Trip[]> {
    const now = new Date();
    const scope = { driverId, status: TripStatus.PUBLISHED };
    const departure = after ? new Date(after.departureTime) : now;
    const trips = await this.dataSource.getRepository(Trip).find({
      where: after && departure > now
        ? [
            { ...scope, departureTime: MoreThan(departure) },
            { ...scope, departureTime: departure, id: MoreThan(after.id) },
          ]
        : { ...scope, departureTime: MoreThan(now) },
      relations: ["stops"],
      order: { departureTime: "ASC", id: "ASC" },
      take,
    });
    await attachRecurringTripTags(this.dataSource, trips);
    return trips;
  }

  async findMyTrips(driverId: string, status?: TripStatus): Promise<Trip[]> {
    const where: any = { driverId };
    if (status) {
      where.status = status;
    }

    const trips=await this.dataSource.getRepository(Trip).find({
      where,
      relations: ["stops", "pricing", "vehicle", "vehicle.driverProfile"],
      order: { departureTime: "DESC" },
    });
    await attachRecurringTripTags(this.dataSource,trips);
    const endedIds = trips
      .filter(({ status }) => status === TripStatus.COMPLETED || status === TripStatus.CANCELLED)
      .map(({ id }) => id);
    if (endedIds.length) {
      const receipts: { tripId: string; amount: string | null; netCollectedAmount: string | null }[] = await this.dataSource.query(
        `SELECT trip_id AS "tripId", SUM(receipt_confirmed_amount)::text AS amount,
         ${DRIVER_RECEIPT_TOTALS}
         FROM ${DRIVER_RECEIPT_BOOKINGS} WHERE trip_id = ANY($1::uuid[]) AND receipt_confirmed_at IS NOT NULL
         GROUP BY trip_id`,
        [endedIds],
      );
      const byTrip = new Map(receipts.map((receipt) => [receipt.tripId, receipt]));
      for (const trip of trips) {
        const receipt = byTrip.get(trip.id);
        trip.historyCollectedAmount = receipt?.amount ?? undefined;
        trip.historyNetCollectedAmount = receipt?.netCollectedAmount ?? undefined;
      }
    }
    return trips;
  }

  async findTripById(id: string): Promise<Trip> {
    const trip = await this.dataSource.getRepository(Trip).findOne({
      where: { id },
      relations: [
        "stops",
        "pricing",
        "vehicle",
        "vehicle.driverProfile",
        "driver",
      ],
    });

    if (!trip) {
      throw new NotFoundException("Không tìm thấy chuyến đi");
    }
    await attachRecurringTripTags(this.dataSource,[trip]);
    return trip;
  }
}
