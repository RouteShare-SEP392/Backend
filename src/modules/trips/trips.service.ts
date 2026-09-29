import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreateTripInput } from './dto/create-trip.input';
import { SearchTripsInput } from './dto/search-trips.input';
import { TripSearchMatch } from './dto/trip-search-match.dto';
import { Trip } from './entities/trip.entity';
import { TripStop } from './entities/trip-stop.entity';
import { TripPricing } from './entities/trip-pricing.entity';
import { StopType } from './enums/stop-type.enum';
import { TripStatus } from './enums/trip-status.enum';
import { VehiclesService } from '../vehicles/vehicles.service';
import { RoutingService } from '../../core/routing/routing.service';
import { VerificationStatus } from '../../common/enums/verification-status.enum';
import { haversineKm } from './utils/geo-distance';

/** Pickup/dropoff within this radius (km) marks a trip as "best match". */
const BEST_MATCH_RADIUS_KM = 5;

@Injectable()
export class TripsService {
  private readonly logger = new Logger(TripsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly vehiclesService: VehiclesService,
    private readonly routingService: RoutingService,
  ) {}

  async createTrip(driverId: string, input: CreateTripInput): Promise<Trip> {
    // 1. Kiểm tra phương tiện và quyền sở hữu
    const vehicle = await this.vehiclesService.findVehicleById(input.vehicleId);
    if (!vehicle) {
      throw new NotFoundException('Không tìm thấy thông tin phương tiện');
    }

    if (vehicle.driverProfile?.userId && vehicle.driverProfile.userId !== driverId) {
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

    // 3. Kiểm tra thời gian xuất phát
    const now = new Date();
    const minDepartureTime = new Date(now.getTime() + 15 * 60000); // Tối thiểu 15 phút tới
    if (new Date(input.departureTime) < minDepartureTime) {
      throw new BadRequestException('Thời gian khởi hành phải sau thời điểm hiện tại ít nhất 15 phút');
    }

    // 4. Tính toán lộ trình qua Goong Routing
    const route = await this.routingService.computeRoute(
      { latitude: input.origin.latitude, longitude: input.origin.longitude },
      { latitude: input.destination.latitude, longitude: input.destination.longitude },
    );

    const departureDate = new Date(input.departureTime);
    const arrivalDate = new Date(departureDate.getTime() + route.durationSeconds * 1000);

    // 5. Tính giá chia sẻ chi phí
    const totalEstimatedFare = Math.round(route.distanceKm * input.costPerKm);

    // 6. Lưu vào cơ sở dữ liệu qua Transaction
    return this.dataSource.transaction(async (manager) => {
      const routeCoordinates =
        route.points && route.points.length > 1
          ? route.points.map((p) => [Number(p.longitude), Number(p.latitude)])
          : [
              [Number(input.origin.longitude), Number(input.origin.latitude)],
              [Number(input.destination.longitude), Number(input.destination.latitude)],
            ];

      const trip = manager.create(Trip, {
        driverId,
        vehicleId: input.vehicleId,
        departureTime: departureDate,
        estimatedArrivalTime: arrivalDate,
        totalSeatsOffered: input.totalSeatsOffered,
        availableSeats: input.totalSeatsOffered,
        luggageAllowed: input.luggageAllowed,
        isInstantBooking: input.isInstantBooking ?? false,
        driverNotes: input.driverNotes,
        routePolyline: route.polyline,
        routeGeometry: {
          type: 'LineString',
          coordinates: routeCoordinates,
        },
        totalDistanceKm: route.distanceKm,
        totalDurationMinutes: route.durationMinutes,
        status: TripStatus.PUBLISHED,
      });

      const savedTrip = await manager.save(Trip, trip);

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

      // Điểm trả (Destination)
      const destinationStop = manager.create(TripStop, {
        tripId: savedTrip.id,
        sequenceOrder: 1,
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

      await manager.save(TripStop, [originStop, destinationStop]);

      // Bảng giá
      const pricing = manager.create(TripPricing, {
        tripId: savedTrip.id,
        baseCostPerKm: input.costPerKm,
        totalEstimatedFare,
      });

      await manager.save(TripPricing, pricing);

      savedTrip.stops = [originStop, destinationStop];
      savedTrip.pricing = pricing;

      return savedTrip;
    });
  }

  async findMyTrips(driverId: string, status?: TripStatus): Promise<Trip[]> {
    const where: any = { driverId };
    if (status) {
      where.status = status;
    }

    return this.dataSource.getRepository(Trip).find({
      where,
      relations: ['stops', 'pricing', 'vehicle'],
      order: { departureTime: 'DESC' },
    });
  }

  async findTripById(id: string): Promise<Trip> {
    const trip = await this.dataSource.getRepository(Trip).findOne({
      where: { id },
      relations: ['stops', 'pricing', 'vehicle', 'driver'],
    });

    if (!trip) {
      throw new NotFoundException('Không tìm thấy chuyến đi');
    }

    return trip;
  }

  /**
   * V1 passenger search — queries published trips directly (no trip_legs v2 table).
   * Matches origin/destination proximity and departure time window.
   */
  async searchTrips(input: SearchTripsInput): Promise<TripSearchMatch[]> {
    const timeWindowMinutes = input.timeWindowMinutes ?? 60;
    const maxPickupRadiusKm = input.maxPickupRadiusKm ?? 10;
    const maxDropoffRadiusKm = input.maxDropoffRadiusKm ?? 10;
    const requestedAt = new Date(input.departureTime);
    const windowStart = new Date(requestedAt.getTime() - timeWindowMinutes * 60 * 1000);
    const windowEnd = new Date(requestedAt.getTime() + timeWindowMinutes * 60 * 1000);

    const qb = this.dataSource
      .getRepository(Trip)
      .createQueryBuilder('trip')
      .innerJoinAndSelect('trip.stops', 'stops')
      .leftJoinAndSelect('trip.pricing', 'pricing')
      .leftJoinAndSelect('trip.vehicle', 'vehicle')
      .leftJoinAndSelect('trip.driver', 'driver')
      .where('trip.status = :status', { status: TripStatus.PUBLISHED })
      .andWhere('trip.availableSeats >= :seatsNeeded', { seatsNeeded: input.seatsNeeded })
      .andWhere('trip.departureTime >= :windowStart', { windowStart })
      .andWhere('trip.departureTime <= :windowEnd', { windowEnd })
      .orderBy('trip.departureTime', 'ASC');

    if (input.vehicleType) {
      qb.andWhere('vehicle.vehicleType = :vehicleType', { vehicleType: input.vehicleType });
    }

    const trips = await qb.getMany();
    const matches: TripSearchMatch[] = [];

    for (const trip of trips) {
      const originStop = trip.stops.find((s) => s.stopType === StopType.ORIGIN);
      const destinationStop = trip.stops.find((s) => s.stopType === StopType.DESTINATION);
      if (!originStop || !destinationStop) continue;

      const pickupDistanceKm = haversineKm(
        input.origin.latitude,
        input.origin.longitude,
        Number(originStop.latitude),
        Number(originStop.longitude),
      );
      const dropoffDistanceKm = haversineKm(
        input.destination.latitude,
        input.destination.longitude,
        Number(destinationStop.latitude),
        Number(destinationStop.longitude),
      );

      if (pickupDistanceKm > maxPickupRadiusKm || dropoffDistanceKm > maxDropoffRadiusKm) {
        continue;
      }

      const departureDeltaMin =
        Math.abs(new Date(trip.departureTime).getTime() - requestedAt.getTime()) / 60000;

      const isBestMatch =
        pickupDistanceKm <= BEST_MATCH_RADIUS_KM &&
        dropoffDistanceKm <= BEST_MATCH_RADIUS_KM &&
        departureDeltaMin <= timeWindowMinutes;

      matches.push({
        trip,
        nearestPickupDistanceKm: Math.round(pickupDistanceKm * 100) / 100,
        nearestDropoffDistanceKm: Math.round(dropoffDistanceKm * 100) / 100,
        nearestPickupLabel: originStop.stopName || originStop.stopAddress,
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
}
