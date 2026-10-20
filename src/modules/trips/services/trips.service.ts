import { TripBaselineService } from '../../maps/services/trip-baseline.service';
import { RouteProximityService } from '../../maps/services/route-proximity.service';
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
  Optional,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { DataSource, EntityManager } from 'typeorm';
import { CreateTripInput } from '../dto/create-trip.input';
import { SearchTripsInput } from '../dto/search-trips.input';
import { TripSearchMatch } from '../dto/trip-search-match.dto';
import { Trip } from '../entities/trip.entity';
import { TripStop } from '../entities/trip-stop.entity';
import { TripPricing } from '../entities/trip-pricing.entity';
import { StopType } from '../enums/stop-type.enum';
import { TripStatus } from '../enums/trip-status.enum';
import { LuggageCapacity } from '../enums/luggage-capacity.enum';
import { VehicleType } from '../../vehicles/enums/vehicle-type.enum';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { TripRoutingService } from '../../maps/services/trip-routing.service';
import { SettingsService } from '../../settings/services/settings.service';
import { buildTripSchedule } from '../engines/trip-schedule.engine';
import { TripRouteLeg } from '../entities/trip-route-leg.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { BookingStatus } from '../../bookings/enums/booking-status.enum';
import { DriverProfile } from '../../drivers/entities/driver-profile.entity';
import { Vehicle } from '../../vehicles/entities/vehicle.entity';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { haversineKm } from '../utils/geo-distance';
import { assertTripHorizon, tripHorizon } from '../utils/trip-horizon';
import {
  TRIP_LIFECYCLE_QUEUE,
  JOB_TRIP_DEPARTURE_REMINDER,
  JOB_TRIP_NO_SHOW_CHECK,
} from '../queues/trip-lifecycle.constants';

/** Bán kính tối đa (km) cho phép tìm kiếm chuyến đi. */
export const DEFAULT_SEARCH_RADIUS_KM = 5;
export const MAX_SEARCH_RADIUS_KM = 5;

/** Điểm đón/trả trong bán kính này được đánh dấu "Gợi ý tốt nhất" (Best match). */
export const BEST_MATCH_RADIUS_KM = 2;

/** Khoảng đệm an toàn giữa 2 chuyến của cùng tài xế / xe để tránh trùng lịch và đảm bảo nghỉ ngơi. */
export const SCHEDULE_CONFLICT_BUFFER_MINUTES = 30;

@Injectable()
export class TripsService {
  private readonly logger = new Logger(TripsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly vehiclesService: VehiclesService,
    private readonly routingService: TripRoutingService,
    private readonly settingsService: SettingsService,
    private readonly baseline: TripBaselineService,
    private readonly proximity: RouteProximityService,
    @Optional()
    @InjectQueue(TRIP_LIFECYCLE_QUEUE)
    private readonly tripLifecycleQueue?: Queue,
  ) {}

  async createTrip(driverId: string, input: CreateTripInput): Promise<Trip> {
    // 1. Kiểm tra phương tiện và quyền sở hữu
    const vehicle = await this.vehiclesService.findVehicleById(input.vehicleId);
    if (!vehicle) {
      throw new NotFoundException('Không tìm thấy thông tin phương tiện');
    }

    if (vehicle.driverProfile?.userId !== driverId) {
      throw new ForbiddenException('Bạn không sở hữu phương tiện này');
    }

    if (vehicle.verificationStatus !== VerificationStatus.APPROVED) {
      throw new ForbiddenException('Phương tiện chưa được phê duyệt giấy tờ kiểm định');
    }

    if (!vehicle.isActive) {
      throw new ForbiddenException('Phương tiện này hiện đang ở trạng thái ngừng hoạt động');
    }

    // 2. Kiểm tra số ghế đăng ký (trừ 1 ghế tài xế)
    const maxOfferableSeats = Math.max(1, vehicle.seatCapacity - 1);
    if (input.totalSeatsOffered > maxOfferableSeats) {
      throw new BadRequestException(
        `Số ghế chia sẻ tối đa cho xe này là ${maxOfferableSeats} ghế (đã trừ 1 ghế tài xế)`,
      );
    }

    // 2.1 Kiểm tra quy định hành lý xe máy
    if (
      vehicle.vehicleType === VehicleType.MOTORBIKE &&
      input.luggageAllowed &&
      input.luggageAllowed !== LuggageCapacity.SMALL &&
      input.luggageAllowed !== LuggageCapacity.NO_LUGGAGE
    ) {
      throw new BadRequestException('Phương tiện xe máy chỉ cho phép mang theo tối đa balo nhỏ.');
    }

    // Một snapshot chính sách cho toàn request: kiểm tra giá/giờ và lịch nghỉ
    // dùng cùng giá trị, kể cả khi admin cập nhật lúc đang gọi Directions.
    // Giới hạn được lưu trên chuyến; thay đổi admin không sửa lịch đã đăng.
    const settings = await this.settingsService.getAppSettings();
    const departureDate = new Date(input.departureTime);
    assertTripHorizon(departureDate);
    if (
      !Number.isFinite(departureDate.getTime()) ||
      departureDate.getTime() < Date.now() + settings.minDepartureLeadMinutes * 60000
    )
      throw new BadRequestException(
        `Thời gian khởi hành phải sau thời điểm hiện tại ít nhất ${settings.minDepartureLeadMinutes} phút.`,
      );
    if (
      !Number.isFinite(input.costPerKm) ||
      input.costPerKm < settings.minCostPerKm ||
      input.costPerKm > settings.maxCostPerKm
    )
      throw new BadRequestException(
        `Đơn giá phải nằm trong khoảng ${settings.minCostPerKm} đến ${settings.maxCostPerKm} đồng/km.`,
      );
    // Gọi provider trước khi giữ khóa DB để không chặn tài xế/xe lâu.
    // Sau khi lấy khóa vẫn phải kiểm tra lại quyền, giờ và xung đột lịch.
    if ((input.waypoints?.length ?? 0) > 0 && !input.baselineRouteId)
      throw new BadRequestException('Vui lòng xác nhận tuyến trước khi thêm điểm nghỉ.');
    const reference = input.baselineRouteId
      ? await this.baseline.resolve(
          driverId,
          input.baselineRouteId,
          input.origin,
          input.destination,
        )
      : null;
    if (reference)
      await this.proximity.validateWaypoints(
        this.baseline.line(reference),
        input.waypoints ?? [],
        settings.maxWaypointDistanceMeters,
      );
    const route =
      reference && !input.waypoints?.length
        ? this.baseline.asTripRoute(reference)
        : await this.routingService.computeTripRoute(
            input.origin,
            input.destination,
            input.waypoints ?? [],
          );
    const schedule = buildTripSchedule(
      departureDate,
      route.legs.map((leg) => leg.durationSeconds),
      (input.waypoints ?? []).map((w) => w.plannedDepartureTime),
      settings.maxStopWaitMinutes,
    );
    const arrivalDate = schedule.estimatedArrivalTime;

    // 6. Tính giá chia sẻ chi phí
    const totalEstimatedFare = Math.round(route.distanceKm * input.costPerKm);

    // 7. Lưu vào cơ sở dữ liệu qua Transaction nguyên tử
    let resultTrip: Trip;
    try {
      resultTrip = await this.dataSource.transaction(async (manager) => {
        const profile = await manager.findOne(DriverProfile, {
          where: { userId: driverId },
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !profile ||
          profile.verificationStatus !== VerificationStatus.APPROVED ||
          (profile.suspendedUntil && profile.suspendedUntil.getTime() > Date.now())
        )
          throw new ForbiddenException('Hồ sơ tài xế chưa được phê duyệt.');
        const lockedVehicle = await manager.findOne(Vehicle, {
          where: { id: input.vehicleId },
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !lockedVehicle ||
          lockedVehicle.driverProfileId !== profile.id ||
          !lockedVehicle.isActive ||
          lockedVehicle.verificationStatus !== VerificationStatus.APPROVED
        )
          throw new ForbiddenException('Phương tiện không còn đủ điều kiện đăng chuyến.');
        if (
          input.totalSeatsOffered > Math.max(1, lockedVehicle.seatCapacity - 1) ||
          lockedVehicle.vehicleType !== vehicle.vehicleType
        )
          throw new BadRequestException(
            'Thông tin phương tiện đã thay đổi. Vui lòng kiểm tra lại.',
          );
        if (departureDate.getTime() < Date.now() + settings.minDepartureLeadMinutes * 60000)
          throw new BadRequestException(
            `Thời gian khởi hành phải sau thời điểm hiện tại ít nhất ${settings.minDepartureLeadMinutes} phút. Vui lòng chọn lại giờ khởi hành.`,
          );
        assertTripHorizon(departureDate);
        await this.validateNoScheduleConflict(
          driverId,
          input.vehicleId,
          departureDate,
          arrivalDate,
          manager,
        );
        const routeCoordinates = route.points.map((p) => [p.longitude, p.latitude]);

        const trip = manager.create(Trip, {
          driverId,
          vehicleId: input.vehicleId,
          departureTime: departureDate,
          estimatedArrivalTime: arrivalDate,
          totalSeatsOffered: input.totalSeatsOffered,
          availableSeats: input.totalSeatsOffered,
          luggageAllowed:
            vehicle.vehicleType === VehicleType.MOTORBIKE
              ? input.luggageAllowed === LuggageCapacity.NO_LUGGAGE
                ? LuggageCapacity.NO_LUGGAGE
                : LuggageCapacity.SMALL
              : (input.luggageAllowed ?? LuggageCapacity.MEDIUM),
          isInstantBooking: input.isInstantBooking ?? false,
          driverNotes: input.driverNotes,
          routePolyline: route.polyline,
          routeGeometry: {
            type: 'LineString',
            coordinates: routeCoordinates,
          },
          totalDistanceKm: route.distanceKm,
          totalDurationMinutes: schedule.totalDurationMinutes,
          maxStopWaitMinutesSnapshot: settings.maxStopWaitMinutes,
          status: TripStatus.PUBLISHED,
        });

        const savedTrip = await manager.save(Trip, trip);

        // Xây dựng danh sách trạm dừng: Origin (0) -> Waypoints (1..N) -> Destination (N+1)
        const stopsToCreate: TripStop[] = [];

        // Điểm đón (Origin)
        const originStop = manager.create(TripStop, {
          tripId: savedTrip.id,
          sequenceOrder: 0,
          stopName: input.origin.stopName,
          stopAddress: input.origin.stopAddress,
          stopType: StopType.ORIGIN,
          latitude: input.origin.latitude,
          longitude: input.origin.longitude,
          location: {
            type: 'Point',
            coordinates: [Number(input.origin.longitude), Number(input.origin.latitude)],
          },
          plannedArrivalTime: departureDate,
          plannedDepartureTime: departureDate,
        });
        stopsToCreate.push(originStop);

        let currentSequence = 1;

        // Các trạm dừng trung gian (Waypoints) nếu có
        if (input.waypoints && input.waypoints.length > 0) {
          const totalWp = input.waypoints.length;
          for (let i = 0; i < totalWp; i++) {
            const wp = input.waypoints[i];
            const planned = schedule.stops[i + 1];

            const wpStop = manager.create(TripStop, {
              tripId: savedTrip.id,
              sequenceOrder: currentSequence++,
              stopName: wp.stopName,
              stopAddress: wp.stopAddress,
              stopType: StopType.INTERMEDIATE_STOP,
              latitude: wp.latitude,
              longitude: wp.longitude,
              location: {
                type: 'Point',
                coordinates: [Number(wp.longitude), Number(wp.latitude)],
              },
              plannedArrivalTime: planned.plannedArrivalTime,
              plannedDepartureTime: planned.plannedDepartureTime,
            });
            stopsToCreate.push(wpStop);
          }
        }

        // Điểm trả (Destination)
        const destinationStop = manager.create(TripStop, {
          tripId: savedTrip.id,
          sequenceOrder: currentSequence,
          stopName: input.destination.stopName,
          stopAddress: input.destination.stopAddress,
          stopType: StopType.DESTINATION,
          latitude: input.destination.latitude,
          longitude: input.destination.longitude,
          location: {
            type: 'Point',
            coordinates: [Number(input.destination.longitude), Number(input.destination.latitude)],
          },
          plannedArrivalTime: arrivalDate,
          plannedDepartureTime: arrivalDate,
        });
        stopsToCreate.push(destinationStop);

        await manager.save(TripStop, stopsToCreate);
        await manager.save(
          TripRouteLeg,
          route.legs.map((leg) =>
            manager.create(TripRouteLeg, {
              tripId: savedTrip.id,
              sequenceOrder: leg.sequenceOrder,
              distanceMeters: leg.distanceMeters,
              durationSeconds: leg.durationSeconds,
              geometry: {
                type: 'LineString',
                coordinates: leg.points.map((p) => [p.longitude, p.latitude]),
              },
            }),
          ),
        );

        // Bảng giá
        const pricing = manager.create(TripPricing, {
          tripId: savedTrip.id,
          baseCostPerKm: input.costPerKm,
          totalEstimatedFare,
        });

        await manager.save(TripPricing, pricing);

        savedTrip.stops = stopsToCreate;
        savedTrip.pricing = pricing;

        return savedTrip;
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Không thể lưu chuyến đi. Vui lòng thử lại sau.');
    }

    // 8. Lên lịch BullMQ Delayed Jobs cho vòng đời chuyến đi
    await this.scheduleTripLifecycleJobs(resultTrip, driverId);

    return resultTrip;
  }

  private async scheduleTripLifecycleJobs(trip: Trip, driverId: string): Promise<void> {
    if (!this.tripLifecycleQueue) {
      return;
    }

    try {
      const nowMs = Date.now();
      const depMs = new Date(trip.departureTime).getTime();
      const reminderDelay = Math.max(0, depMs - 15 * 60000 - nowMs);
      const noShowDelay = Math.max(0, depMs + 15 * 60000 - nowMs);

      await this.tripLifecycleQueue.add(
        JOB_TRIP_DEPARTURE_REMINDER,
        { tripId: trip.id, driverId },
        {
          delay: reminderDelay,
          jobId: `reminder-${trip.id}`,
          removeOnComplete: true,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
        },
      );

      await this.tripLifecycleQueue.add(
        JOB_TRIP_NO_SHOW_CHECK,
        { tripId: trip.id },
        {
          delay: noShowDelay,
          jobId: `no-show-${trip.id}`,
          removeOnComplete: true,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
        },
      );

      this.logger.log(
        `Đã lên lịch 2 lifecycle jobs cho chuyến xe ${trip.id} (Nhắc nhở: ${reminderDelay}ms, No-Show: ${noShowDelay}ms)`,
      );
    } catch (err: any) {
      this.logger.warn(`Không thể lên lịch BullMQ job cho chuyến xe ${trip.id}: ${err.message}`);
    }
  }

  /**
   * Kiểm tra và chặn tạo chuyến nếu tài xế hoặc phương tiện đã có chuyến đi khác
   * trong khoảng thời gian giao thoa kèm khoảng đệm an toàn 30 phút.
   */
  async validateNoScheduleConflict(
    driverId: string,
    vehicleId: string,
    departureTime: Date,
    estimatedArrivalTime: Date,
    manager: EntityManager | DataSource = this.dataSource,
  ): Promise<void> {
    const bufferMs = SCHEDULE_CONFLICT_BUFFER_MINUTES * 60 * 1000;
    const windowStart = new Date(departureTime.getTime() - bufferMs);
    const windowEnd = new Date(estimatedArrivalTime.getTime() + bufferMs);

    const conflictingTrip = await manager
      .getRepository(Trip)
      .createQueryBuilder('trip')
      .where('(trip.driverId = :driverId OR trip.vehicleId = :vehicleId)', {
        driverId,
        vehicleId,
      })
      .andWhere('trip.status IN (:...activeStatuses)', {
        activeStatuses: [TripStatus.PUBLISHED, TripStatus.IN_PROGRESS],
      })
      .andWhere('trip.departureTime <= :windowEnd', { windowEnd })
      .andWhere('trip.estimatedArrivalTime >= :windowStart', { windowStart })
      .getOne();

    if (conflictingTrip) {
      throw new BadRequestException(
        'Tài xế hoặc phương tiện đã có chuyến đi khác trong khung giờ này (cần cách tối thiểu 30 phút giữa các chuyến để đảm bảo an toàn nghỉ ngơi)',
      );
    }
  }

  async findMyTrips(driverId: string, status?: TripStatus): Promise<Trip[]> {
    const where: any = { driverId };
    if (status) {
      where.status = status;
    }

    return this.dataSource.getRepository(Trip).find({
      where,
      relations: ['stops', 'pricing', 'vehicle', 'vehicle.driverProfile'],
      order: { departureTime: 'DESC' },
    });
  }

  async findTripById(id: string): Promise<Trip> {
    const trip = await this.dataSource.getRepository(Trip).findOne({
      where: { id },
      relations: ['stops', 'pricing', 'vehicle', 'vehicle.driverProfile', 'driver'],
    });

    if (!trip) {
      throw new NotFoundException('Không tìm thấy chuyến đi');
    }

    return trip;
  }

  /**
   * Stop-based overlap passenger search using PostGIS spatial queries.
   * Matches any pickup/dropoff stop pair where pickup.sequenceOrder < dropoff.sequenceOrder,
   * pickup is within radius, dropoff is within radius, and pickup time is within timeWindow.
   */
  async searchTrips(input: SearchTripsInput): Promise<TripSearchMatch[]> {
    const now = Date.now();
    assertTripHorizon(new Date(input.departureTime), now);
    const settings = await this.settingsService.getAppSettings();
    const timeWindowMinutes = input.timeWindowMinutes ?? 60;
    const maxPickupRadiusKm = Math.min(
      input.maxPickupRadiusKm ?? settings.defaultSearchRadiusMeters / 1000,
      MAX_SEARCH_RADIUS_KM,
    );
    const maxDropoffRadiusKm = Math.min(
      input.maxDropoffRadiusKm ?? settings.defaultSearchRadiusMeters / 1000,
      MAX_SEARCH_RADIUS_KM,
    );
    const pickupRadiusMeters = maxPickupRadiusKm * 1000;
    const dropoffRadiusMeters = maxDropoffRadiusKm * 1000;

    const requestedAt = new Date(input.departureTime);
    const windowStart = new Date(Math.max(now, requestedAt.getTime() - timeWindowMinutes * 60 * 1000));
    const windowEnd = new Date(Math.min(tripHorizon(now).end - 1, requestedAt.getTime() + timeWindowMinutes * 60 * 1000));

    const qb = this.dataSource
      .getRepository(Trip)
      .createQueryBuilder('trip')
      .innerJoinAndSelect('trip.stops', 'stops')
      .leftJoinAndSelect('trip.pricing', 'pricing')
      .leftJoinAndSelect('trip.vehicle', 'vehicle')
      .leftJoinAndSelect('vehicle.driverProfile', 'vehicleDriverProfile')
      .leftJoinAndSelect('trip.driver', 'driver')
      .innerJoin('trip.stops', 'pickup_stop')
      .innerJoin('trip.stops', 'dropoff_stop')
      .where('trip.status = :status', { status: TripStatus.PUBLISHED })
      .andWhere('trip.availableSeats >= :seatsNeeded', {
        seatsNeeded: input.seatsNeeded,
      })
      .andWhere('pickup_stop.sequenceOrder < dropoff_stop.sequenceOrder')
      .andWhere(
        `ST_DWithin(
          pickup_stop.location::geography,
          ST_SetSRID(ST_Point(:originLng, :originLat), 4326)::geography,
          :pickupRadiusMeters
        )`,
        {
          originLng: input.origin.longitude,
          originLat: input.origin.latitude,
          pickupRadiusMeters,
        },
      )
      .andWhere(
        `ST_DWithin(
          dropoff_stop.location::geography,
          ST_SetSRID(ST_Point(:destLng, :destLat), 4326)::geography,
          :dropoffRadiusMeters
        )`,
        {
          destLng: input.destination.longitude,
          destLat: input.destination.latitude,
          dropoffRadiusMeters,
        },
      )
      .andWhere('pickup_stop.plannedArrivalTime >= :windowStart', {
        windowStart,
      })
      .andWhere('pickup_stop.plannedArrivalTime <= :windowEnd', { windowEnd })
      .orderBy('trip.departureTime', 'ASC');

    if (input.vehicleType) {
      qb.andWhere('vehicle.vehicleType = :vehicleType', {
        vehicleType: input.vehicleType,
      });
    }

    const trips = await qb.getMany();
    const matches: TripSearchMatch[] = [];

    for (const trip of trips) {
      if (!trip.stops || trip.stops.length < 2) continue;

      const sortedStops = [...trip.stops].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
      let bestPair: {
        pickup: TripStop;
        dropoff: TripStop;
        pickupDist: number;
        dropoffDist: number;
      } | null = null;

      for (let i = 0; i < sortedStops.length; i++) {
        const p = sortedStops[i];
        const pTime = new Date(p.plannedArrivalTime).getTime();
        if (pTime < windowStart.getTime() || pTime > windowEnd.getTime()) continue;

        const pDist = haversineKm(
          input.origin.latitude,
          input.origin.longitude,
          Number(p.latitude),
          Number(p.longitude),
        );
        if (pDist > maxPickupRadiusKm) continue;

        for (let j = i + 1; j < sortedStops.length; j++) {
          const d = sortedStops[j];
          const dDist = haversineKm(
            input.destination.latitude,
            input.destination.longitude,
            Number(d.latitude),
            Number(d.longitude),
          );
          if (dDist > maxDropoffRadiusKm) continue;

          if (!bestPair || pDist + dDist < bestPair.pickupDist + bestPair.dropoffDist) {
            bestPair = {
              pickup: p,
              dropoff: d,
              pickupDist: pDist,
              dropoffDist: dDist,
            };
          }
        }
      }

      if (!bestPair) continue;

      const isBestMatch =
        bestPair.pickupDist <= BEST_MATCH_RADIUS_KM && bestPair.dropoffDist <= BEST_MATCH_RADIUS_KM;

      matches.push({
        trip,
        nearestPickupDistanceKm: Math.round(bestPair.pickupDist * 100) / 100,
        nearestDropoffDistanceKm: Math.round(bestPair.dropoffDist * 100) / 100,
        nearestPickupLabel: bestPair.pickup.stopName || bestPair.pickup.stopAddress,
        isBestMatch,
      });
    }

    matches.sort((a, b) => {
      if (a.isBestMatch !== b.isBestMatch) return a.isBestMatch ? -1 : 1;
      if (a.nearestPickupDistanceKm !== b.nearestPickupDistanceKm) {
        return a.nearestPickupDistanceKm - b.nearestPickupDistanceKm;
      }
      return new Date(a.trip.departureTime).getTime() - new Date(b.trip.departureTime).getTime();
    });

    return matches;
  }

  async startTrip(driverId: string, tripId: string): Promise<Trip> {
    const tripRepo = this.dataSource.getRepository(Trip);
    const trip = await tripRepo.findOne({ where: { id: tripId } });
    if (!trip) throw new NotFoundException('Không tìm thấy chuyến đi');
    if (trip.driverId !== driverId) {
      throw new ForbiddenException('Bạn không phải tài xế của chuyến đi này');
    }
    if (trip.status !== TripStatus.PUBLISHED) {
      throw new BadRequestException('Chỉ có thể bắt đầu chuyến đi đang ở trạng thái PUBLISHED');
    }

    trip.status = TripStatus.IN_PROGRESS;
    return tripRepo.save(trip);
  }

  async completeTrip(driverId: string, tripId: string): Promise<Trip> {
    const tripRepo = this.dataSource.getRepository(Trip);
    const trip = await tripRepo.findOne({ where: { id: tripId } });
    if (!trip) throw new NotFoundException('Không tìm thấy chuyến đi');
    if (trip.driverId !== driverId) {
      throw new ForbiddenException('Bạn không phải tài xế của chuyến đi này');
    }
    if (trip.status !== TripStatus.IN_PROGRESS) {
      throw new BadRequestException('Chỉ có thể kết thúc chuyến đi đang ở trạng thái IN_PROGRESS');
    }

    // Tự động chuyển tất cả các booking đang CONFIRMED hoặc IN_PROGRESS sang COMPLETED
    await this.dataSource
      .createQueryBuilder()
      .update(Booking)
      .set({
        status: BookingStatus.COMPLETED,
        completedAt: new Date(),
      })
      .where('tripId = :tripId', { tripId })
      .andWhere('status IN (:...activeStatuses)', {
        activeStatuses: [BookingStatus.CONFIRMED, BookingStatus.IN_PROGRESS],
      })
      .execute();

    trip.status = TripStatus.COMPLETED;
    return tripRepo.save(trip);
  }
}
