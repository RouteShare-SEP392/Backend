import { DRIVER_RECEIPT_TOTALS } from "../../bookings/engines/driver-receipt-totals";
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
import { DataSource, EntityManager } from "typeorm";
import { CreateTripInput } from "../dto/create-trip.input";
import { Vehicle } from "../../vehicles/entities/vehicle.entity";
import { Trip } from "../entities/trip.entity";
import { TripStatus } from "../enums/trip-status.enum";

import { TripPublicationService } from "./publication/trip-publication.service";
import { TripScheduleService } from "./publication/trip-schedule.service";
export { SCHEDULE_CONFLICT_BUFFER_MINUTES } from "./publication/trip-schedule.service";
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
    const prepared = await this.publication.prepare(driverId, input);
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
      driverId,
      vehicleId,
      departureTime,
      estimatedArrivalTime,
    });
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
         FROM bookings WHERE trip_id = ANY($1::uuid[]) AND receipt_confirmed_at IS NOT NULL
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
