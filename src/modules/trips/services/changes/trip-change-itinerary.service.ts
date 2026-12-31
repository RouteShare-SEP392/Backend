import { BadRequestException, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import { BookingPointPolicy } from '../../enums/booking-point-policy.enum';
import { Trip } from "../../entities/trip.entity";
import { TripRouteLeg } from "../../entities/trip-route-leg.entity";
import { TripStop } from "../../entities/trip-stop.entity";
import { PreviewTripChangeInput } from "../../dto/trip-change.input";
import { PreparedTrip } from "../publication/trip-publication.service";
import { TripsService } from "../trips.service";
import { SettingsService } from "../../../settings/services/settings.service";

@Injectable()
export class TripChangeItineraryService {
  constructor(
    private readonly db: DataSource,
    private readonly settings: SettingsService,
    private readonly trips: TripsService,
  ) {}
  async preparedFromTrip(trip: Trip): Promise<PreparedTrip> {
    const saved = await this.trips.findTripById(trip.id);
    const legs = await this.db
      .getRepository(TripRouteLeg)
      .find({ where: { tripId: trip.id }, order: { sequenceOrder: "ASC" } });
    const stops = [...saved.stops].sort(
      (a, b) => a.sequenceOrder - b.sequenceOrder,
    );
    if (!saved.pricing || stops.length < 2 || legs.length !== stops.length - 1)
      throw new BadRequestException(
        "Thiếu dữ liệu lịch trình đã lưu. Không thể đổi giờ.",
      );
    const point = (s: TripStop) => ({
      stopName: s.stopName,
      stopAddress: s.stopAddress,
      latitude: Number(s.latitude),
      longitude: Number(s.longitude),
    });
    const policy = await this.settings.getAppSettings();
    return {
      ownerId: trip.driverId,
      input: {
        vehicleId: trip.vehicleId,
        departureTime: trip.departureTime,
        totalSeatsOffered: trip.totalSeatsOffered,
        luggageAllowed: trip.luggageAllowed,
        isInstantBooking: trip.isInstantBooking,
        bookingPointPolicy: trip.bookingPointPolicy ?? undefined,
        driverNotes: trip.driverNotes,
        origin: point(stops[0]),
        destination: point(stops.at(-1)!),
        waypoints: stops.slice(1, -1).map((s) => ({
          ...point(s),
          plannedDepartureTime: s.plannedDepartureTime,
          allowsPickup: s.allowsPickup,
          allowsDropoff: s.allowsDropoff,
        })),
        costPerKm: Number(saved.pricing.baseCostPerKm),
      },
      vehicle: saved.vehicle!,
      settings: policy,
      departureDate: trip.departureTime,
      arrivalDate: trip.estimatedArrivalTime,
      totalEstimatedFare: Number(saved.pricing.totalEstimatedFare),
      route: {
        distanceKm: Number(trip.totalDistanceKm),
        distanceMeters: Math.round(Number(trip.totalDistanceKm) * 1000),
        durationMinutes: trip.totalDurationMinutes,
        durationSeconds: legs.reduce((n, l) => n + l.durationSeconds, 0),
        polyline: trip.routePolyline,
        points: trip.routeGeometry.coordinates.map(([longitude, latitude]) => ({
          latitude,
          longitude,
        })),
        legs: legs.map((l) => ({
          sequenceOrder: l.sequenceOrder,
          distanceMeters: l.distanceMeters,
          durationSeconds: l.durationSeconds,
          polyline: "",
          points: l.geometry.coordinates.map(([longitude, latitude]) => ({
            latitude,
            longitude,
          })),
        })),
      },
      schedule: {
        totalDurationMinutes: trip.totalDurationMinutes,
        estimatedArrivalTime: trip.estimatedArrivalTime,
        stops: stops.map((s) => ({
          sequenceOrder: s.sequenceOrder,
          plannedArrivalTime: s.plannedArrivalTime,
          plannedDepartureTime: s.plannedDepartureTime,
        })),
      },
    };
  }
  assertFrozen(trip: Trip, prepared: PreparedTrip): void {
    const input = prepared.input;
    if (
      input.vehicleId !== trip.vehicleId ||
      input.totalSeatsOffered !== trip.totalSeatsOffered ||
      input.isInstantBooking !== trip.isInstantBooking ||
      input.costPerKm !== Number(trip.pricing?.baseCostPerKm)
    )
      throw new BadRequestException(
        "Không được đổi xe, số ghế, đơn giá hoặc chế độ duyệt sau khi đăng.",
      );
  }
  routeChanged(trip: Trip, input?: PreviewTripChangeInput["route"]): boolean {
    if (!input) return false;
    if (trip.bookingPointPolicy && Boolean(input.waypoints?.length) !==
        (trip.bookingPointPolicy === BookingPointPolicy.PUBLISHED_STOPS_V1))
      throw new BadRequestException('Không thể đổi hình thức đón trả của chuyến đã đăng.');
    const stops = [...trip.stops].sort(
      (a, b) => a.sequenceOrder - b.sequenceOrder,
    );
    const chosen = [
      input.origin,
      ...(input.waypoints ?? []),
      input.destination,
    ];
    if (stops.length !== chosen.length) return true;
    return stops.some((stop, index) => {
      const point = chosen[index];
      if (
        Number(stop.latitude) !== point.latitude ||
        Number(stop.longitude) !== point.longitude
      )
        return true;
      if (index === 0 || index === stops.length - 1) return false;
      const departure = input.waypoints?.[index - 1].plannedDepartureTime;
      const proposed = departure
        ? new Date(departure).getTime() -
          new Date(input.departureTime).getTime()
        : stop.plannedArrivalTime.getTime() - trip.departureTime.getTime();
      return (
        proposed !==
        stop.plannedDepartureTime.getTime() - trip.departureTime.getTime()
      );
    });
  }
}
