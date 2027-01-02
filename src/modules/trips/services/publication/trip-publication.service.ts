import { TripBaselineService } from "../../../maps/services/trip-baseline.service";
import { RouteProximityService } from "../../../maps/services/route-proximity.service";
import { assertAccountOpen } from '../../../account-locks/account-lock-gate';
import { assertConductAllowed } from '../../../conduct/conduct-gate';
import { resolvePublicationFeePolicy } from '../../../driver-fees/driver-fee-ledger';
import { estimatePublicationFeeVnd } from '../../../driver-fees/engines/wallet-fee.engine';
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { EntityManager } from "typeorm";
import { CreateTripInput } from "../../dto/create-trip.input";
import { Trip } from "../../entities/trip.entity";
import { TripStop } from "../../entities/trip-stop.entity";
import { TripPricing } from "../../entities/trip-pricing.entity";
import { StopType } from "../../enums/stop-type.enum";
import { TripStatus } from "../../enums/trip-status.enum";
import { LuggageCapacity } from "../../enums/luggage-capacity.enum";
import { VehicleType } from "../../../vehicles/enums/vehicle-type.enum";
import { VehiclesService } from "../../../vehicles/services/vehicles.service";
import { TripRoutingService } from "../../../maps/services/trip-routing.service";
import { SettingsService } from "../../../settings/services/settings.service";
import { buildTripSchedule } from "../../engines/trip-schedule.engine";
import { TripRouteLeg } from "../../entities/trip-route-leg.entity";
import { TripLeg } from "../../entities/trip-leg.entity";
import { DriverProfile } from "../../../drivers/entities/driver-profile.entity";
import { driverSuspensionMessage } from "../../../drivers/driver-suspension";
import { Vehicle } from "../../../vehicles/entities/vehicle.entity";
import { VerificationStatus } from "../../../../common/enums/verification-status.enum";
import { assertTripHorizon } from "../../utils/trip-horizon";
import { ComputedTripRoute } from "../../../maps/dto/route-result.dto";
import { AppSettings } from "../../../settings/dto/app-settings.dto";
import { TripScheduleResult } from "../../engines/trip-schedule.engine";
import { TripScheduleService } from "./trip-schedule.service";
import type { RouteLineString } from "../../../maps/trip-baseline.types";
export interface PreparedTrip {
  ownerId: string;
  input: CreateTripInput;
  vehicle: Vehicle;
  settings: AppSettings;
  route: ComputedTripRoute;
  departureDate: Date;
  arrivalDate: Date;
  schedule: TripScheduleResult;
  totalEstimatedFare: number;
  baselineGeometry?: RouteLineString;
}
@Injectable()
export class TripPublicationService {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly routingService: TripRoutingService,
    private readonly settingsService: SettingsService,
    private readonly baseline: TripBaselineService,
    private readonly proximity: RouteProximityService,
    private readonly scheduleService: TripScheduleService,
  ) {}
  async prepare(
    driverId: string,
    input: CreateTripInput,
    saved?: PreparedTrip,
  ): Promise<PreparedTrip> {
    // 1. Kiểm tra phương tiện và quyền sở hữu
    const vehicle = await this.vehiclesService.findVehicleById(input.vehicleId);
    if (!vehicle) {
      throw new NotFoundException("Không tìm thấy thông tin phương tiện");
    }

    if (vehicle.driverProfile?.userId !== driverId) {
      throw new ForbiddenException("Bạn không sở hữu phương tiện này");
    }

    if (vehicle.verificationStatus !== VerificationStatus.APPROVED) {
      throw new ForbiddenException(
        "Phương tiện chưa được phê duyệt giấy tờ kiểm định",
      );
    }

    if (!vehicle.isActive) {
      throw new ForbiddenException(
        "Phương tiện này hiện đang ở trạng thái ngừng hoạt động",
      );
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
      throw new BadRequestException(
        "Phương tiện xe máy chỉ cho phép mang theo tối đa balo nhỏ.",
      );
    }

    // Một snapshot chính sách cho toàn request: kiểm tra giá/giờ và lịch dừng
    // dùng cùng giá trị, kể cả khi admin cập nhật lúc đang gọi Directions.
    // Giới hạn được lưu trên chuyến; thay đổi admin không sửa lịch đã đăng.
    const settings = await this.settingsService.getAppSettings();
    const departureDate = new Date(input.departureTime);
    assertTripHorizon(departureDate);
    if (
      !Number.isFinite(departureDate.getTime()) ||
      departureDate.getTime() <
        Date.now() + settings.minDepartureLeadMinutes * 60000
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
    const coordinates = (trip: CreateTripInput) =>
      JSON.stringify(
        [trip.origin, ...(trip.waypoints ?? []), trip.destination].map(
          (point) => [Number(point.latitude), Number(point.longitude)],
        ),
      );
    const reuse =
      saved?.ownerId === driverId &&
      coordinates(saved.input) === coordinates(input);
    const savedBaseline = reuse ? saved.baselineGeometry : undefined;
    if (
      (input.waypoints?.length ?? 0) > 0 &&
      !input.baselineRouteId &&
      !savedBaseline
    )
      throw new BadRequestException(
        "Vui lòng xác nhận tuyến trước khi thêm điểm dừng.",
      );
    const reference =
      input.baselineRouteId && !savedBaseline
        ? await this.baseline.resolve(
            driverId,
            input.baselineRouteId,
            input.origin,
            input.destination,
          )
        : null;
    const baselineGeometry =
      savedBaseline ?? (reference ? this.baseline.line(reference) : undefined);
    if (baselineGeometry)
      await this.proximity.validateWaypoints(
        baselineGeometry,
        input.waypoints ?? [],
        settings.maxWaypointDistanceMeters,
      );
    const route = reuse
      ? structuredClone(saved.route)
      : reference && !input.waypoints?.length
        ? this.baseline.asTripRoute(reference)
        : await this.routingService.computeTripRoute(
            input.origin,
            input.destination,
            input.waypoints ?? [],
          );
    if (
      route.legs.some(
        (leg) =>
          leg.points.length < 2 ||
          !leg.points.some(
            (point, index) =>
              index > 0 &&
              (Number(point.latitude) !== Number(leg.points[0].latitude) ||
                Number(point.longitude) !== Number(leg.points[0].longitude)),
          ),
      )
    )
      throw new BadRequestException("Dữ liệu chặng của tuyến không hợp lệ");
    const schedule = buildTripSchedule(
      departureDate,
      route.legs.map((leg) => leg.durationSeconds),
      (input.waypoints ?? []).map((w) => w.plannedDepartureTime),
      settings.maxStopWaitMinutes,
    );
    const arrivalDate = schedule.estimatedArrivalTime;

    // 6. Tính giá chia sẻ chi phí
    const totalEstimatedFare = Math.round(route.distanceKm * input.costPerKm);

    return {
      ownerId: driverId,
      input,
      vehicle,
      settings,
      route,
      departureDate,
      arrivalDate,
      schedule,
      totalEstimatedFare,
      baselineGeometry,
    };
  }
  async write(
    manager: EntityManager,
    driverId: string,
    prepared: PreparedTrip,
    policy?: AppSettings,
    purpose: 'NEW' | 'REPLACEMENT' = 'NEW',
    tripId?: string,
    replacementWalletFeeEnabled = false,
  ): Promise<Trip> {
    const settings = await this.assertReady(
      manager,
      driverId,
      prepared,
      undefined,
      policy,
    );
    let walletFeeCollectionEnabled = replacementWalletFeeEnabled;
    if (purpose === 'NEW') {
      await assertAccountOpen(manager, driverId);
      await assertConductAllowed(manager, driverId, 'DRIVER');
      walletFeeCollectionEnabled = await resolvePublicationFeePolicy(
        manager,
        driverId,
        settings.walletMinPublicationBalanceVnd,
        estimatePublicationFeeVnd(prepared.totalEstimatedFare, settings.platformFeePercent),
      );
    }
    const {
      input,
      vehicle,
      route,
      departureDate,
      arrivalDate,
      schedule,
      totalEstimatedFare,
    } = prepared;
    const routeCoordinates = route.points.map((p) => [p.longitude, p.latitude]);

    const trip = manager.create(Trip, {
      ...(tripId ? { id: tripId } : {}),
      platformFeePercentSnapshot: settings.platformFeePercent.toFixed(2),
      walletFeeCollectionEnabled,
      driverId,
      vehicleId: input.vehicleId,
      departureTime: departureDate,
      originalDepartureTime: departureDate,
      revision: 1,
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
      bookingPointPolicy: input.bookingPointPolicy ?? null,
      driverNotes: input.driverNotes,
      routePolyline: route.polyline,
      routeGeometry: {
        type: "LineString",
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
      allowsPickup: true,
      latitude: input.origin.latitude,
      longitude: input.origin.longitude,
      location: {
        type: "Point",
        coordinates: [
          Number(input.origin.longitude),
          Number(input.origin.latitude),
        ],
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
          allowsPickup: wp.allowsPickup ?? false,
          allowsDropoff: wp.allowsDropoff ?? false,
          latitude: wp.latitude,
          longitude: wp.longitude,
          location: {
            type: "Point",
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
      allowsDropoff: true,
      latitude: input.destination.latitude,
      longitude: input.destination.longitude,
      location: {
        type: "Point",
        coordinates: [
          Number(input.destination.longitude),
          Number(input.destination.latitude),
        ],
      },
      plannedArrivalTime: arrivalDate,
      plannedDepartureTime: arrivalDate,
    });
    stopsToCreate.push(destinationStop);

    if (
      route.legs.length !== stopsToCreate.length - 1 ||
      route.legs.some(
        (leg, index) => leg.sequenceOrder !== index || leg.distanceMeters <= 0,
      )
    )
      throw new BadRequestException("Dữ liệu chặng của tuyến không hợp lệ");
    const savedStops = await manager.save(TripStop, stopsToCreate);
    const savedRouteLegs = await manager.save(
      TripRouteLeg,
      route.legs.map((leg) =>
        manager.create(TripRouteLeg, {
          tripId: savedTrip.id,
          sequenceOrder: leg.sequenceOrder,
          distanceMeters: leg.distanceMeters,
          durationSeconds: leg.durationSeconds,
          geometry: {
            type: "LineString",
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

    await manager.save(
      TripLeg,
      savedRouteLegs.map((leg, index) =>
        manager.create(TripLeg, {
          tripId: savedTrip.id,
          routeLegId: leg.id,
          fromStopId: savedStops[index].id,
          toStopId: savedStops[index + 1].id,
          sequenceOrder: leg.sequenceOrder,
          distanceMeters: leg.distanceMeters,
          costPerKm: input.costPerKm.toFixed(2),
          segmentCost: (
            Math.round(
              (leg.distanceMeters * Math.round(input.costPerKm * 100)) / 1000,
            ) / 100
          ).toFixed(2),
        }),
      ),
    );

    savedTrip.stops = stopsToCreate;
    savedTrip.pricing = pricing;

    return savedTrip;
  }
  getPolicy(manager?: EntityManager): Promise<AppSettings> {
    return this.settingsService.getAppSettings(manager);
  }
  async assertReady(
    manager: EntityManager,
    driverId: string,
    prepared: PreparedTrip,
    excludeTripId?: string,
    policy?: AppSettings,
  ): Promise<AppSettings> {
    if (prepared.ownerId !== driverId)
      throw new ForbiddenException("Bạn không sở hữu bản nháp này.");
    const { input, vehicle, departureDate, arrivalDate } = prepared;
    const settings =
      policy ?? (await this.settingsService.getAppSettings(manager));
    if (
      !Number.isFinite(input.costPerKm) ||
      input.costPerKm < settings.minCostPerKm ||
      input.costPerKm > settings.maxCostPerKm
    ) {
      throw new BadRequestException(
        `Đơn giá phải nằm trong khoảng ${settings.minCostPerKm} đến ${settings.maxCostPerKm} đồng/km. Vui lòng chỉnh mẫu lịch.`,
      );
    }
    // Revalidate actual waits; a harmless policy change does not invalidate a
    // reusable template and never moves a driver-selected departure.
    buildTripSchedule(
      new Date(departureDate),
      prepared.route.legs.map((leg) => leg.durationSeconds),
      (input.waypoints ?? []).map((stop) =>
        stop.plannedDepartureTime
          ? new Date(stop.plannedDepartureTime)
          : undefined,
      ),
      settings.maxStopWaitMinutes,
    );
    if (
      (input.waypoints?.length ?? 0) > 0 &&
      settings.maxWaypointDistanceMeters !==
        prepared.settings.maxWaypointDistanceMeters
    ) {
      if (prepared.baselineGeometry)
        await this.proximity.validateWaypoints(
          prepared.baselineGeometry,
          input.waypoints!,
          settings.maxWaypointDistanceMeters,
        );
      else if (
        settings.maxWaypointDistanceMeters > 0 &&
        (prepared.settings.maxWaypointDistanceMeters === 0 ||
          settings.maxWaypointDistanceMeters < prepared.settings.maxWaypointDistanceMeters)
      )
        throw new BadRequestException(
          "Giới hạn điểm dừng đã thay đổi. Vui lòng chỉnh mẫu và xác nhận lại tuyến gốc.",
        );
    }
    await this.scheduleService.lockResources(manager, driverId, [
      input.vehicleId,
    ]);
    const profile = await manager.findOne(DriverProfile, {
      where: { userId: driverId },
      lock: { mode: "pessimistic_write" },
    });
    if (!profile || profile.verificationStatus !== VerificationStatus.APPROVED)
      throw new ForbiddenException("Hồ sơ tài xế chưa được phê duyệt.");
    if (profile.suspendedUntil && profile.suspendedUntil.getTime() > Date.now())
      throw new ForbiddenException(
        driverSuspensionMessage(profile.suspendedUntil),
      );
    const lockedVehicle = await manager.findOne(Vehicle, {
      where: { id: input.vehicleId },
      lock: { mode: "pessimistic_write" },
    });
    if (
      !lockedVehicle ||
      lockedVehicle.driverProfileId !== profile.id ||
      !lockedVehicle.isActive ||
      lockedVehicle.verificationStatus !== VerificationStatus.APPROVED
    )
      throw new ForbiddenException(
        "Phương tiện không còn đủ điều kiện đăng chuyến.",
      );
    if (
      input.totalSeatsOffered > Math.max(1, lockedVehicle.seatCapacity - 1) ||
      lockedVehicle.vehicleType !== vehicle.vehicleType
    )
      throw new BadRequestException(
        "Thông tin phương tiện đã thay đổi. Vui lòng kiểm tra lại.",
      );
    if (
      departureDate.getTime() <
      Date.now() + settings.minDepartureLeadMinutes * 60000
    )
      throw new BadRequestException(
        `Thời gian khởi hành phải sau thời điểm hiện tại ít nhất ${settings.minDepartureLeadMinutes} phút. Vui lòng chọn lại giờ khởi hành.`,
      );
    assertTripHorizon(departureDate);
    await this.scheduleService.assertNoConflict(
      manager,
      {
        driverId,
        vehicleId: input.vehicleId,
        bufferMinutes: settings.scheduleConflictBufferMinutes,
        departureTime: departureDate,
        estimatedArrivalTime: arrivalDate,
      },
      excludeTripId,
    );
    return settings;
  }
}
