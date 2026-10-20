import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { Booking } from '../entities/booking.entity';
import { BookingStatus } from '../enums/booking-status.enum';
import { RequestBookingInput } from '../dto/request-booking.input';
import { BookingDecision, RespondBookingInput } from '../dto/respond-booking.input';
import { CancelBookingInput } from '../dto/cancel-booking.input';
import { Trip } from '../../trips/entities/trip.entity';
import { TripStatus } from '../../trips/enums/trip-status.enum';
import { TripStop } from '../../trips/entities/trip-stop.entity';
import { TripPricing } from '../../trips/entities/trip-pricing.entity';
import { Review } from '../../reviews/entities/review.entity';

@Injectable()
export class BookingsService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(Trip)
    private readonly tripRepo: Repository<Trip>,
    @InjectRepository(TripStop)
    private readonly stopRepo: Repository<TripStop>,
    private readonly dataSource: DataSource,
  ) {}

  private generateBookingCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'RS-';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  async findMyBookings(passengerId: string, status?: BookingStatus): Promise<Booking[]> {
    const query = this.bookingRepo
      .createQueryBuilder('booking')
      .leftJoinAndSelect('booking.trip', 'trip')
      .leftJoinAndSelect('trip.driver', 'driver')
      .leftJoinAndSelect('trip.vehicle', 'vehicle')
      .leftJoinAndSelect('booking.pickupStop', 'pickupStop')
      .leftJoinAndSelect('booking.dropoffStop', 'dropoffStop')
      .where('booking.passenger_id = :passengerId', { passengerId })
      .orderBy('booking.created_at', 'DESC');

    if (status) {
      query.andWhere('booking.status = :status', { status });
    }

    return query.getMany();
  }

  async findTripBookings(driverId: string, tripId: string): Promise<Booking[]> {
    const trip = await this.tripRepo.findOne({ where: { id: tripId } });
    if (!trip) throw new NotFoundException('Không tìm thấy chuyến đi');
    if (trip.driverId !== driverId) {
      throw new ForbiddenException('Bạn không phải tài xế của chuyến đi này');
    }

    return this.bookingRepo.find({
      where: { tripId },
      relations: ['passenger', 'pickupStop', 'dropoffStop'],
      order: { createdAt: 'ASC' },
    });
  }

  async findBookingById(userId: string, bookingId: string): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
      relations: ['trip', 'trip.driver', 'trip.vehicle', 'passenger', 'pickupStop', 'dropoffStop'],
    });

    if (!booking) throw new NotFoundException('Không tìm thấy thông tin đặt chỗ');
    if (booking.passengerId !== userId && booking.trip?.driverId !== userId) {
      throw new ForbiddenException('Bạn không có quyền truy cập thông tin đặt chỗ này');
    }

    return booking;
  }

  async requestBooking(passengerId: string, input: RequestBookingInput): Promise<Booking> {
    return this.dataSource.transaction(async (manager) => {
      // 1. Lock trip row để cập nhật ghế trống atomic (không lock outer join nullable pricing)
      const trip = await manager.findOne(Trip, {
        where: { id: input.tripId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!trip) throw new NotFoundException('Không tìm thấy chuyến đi');

      const pricing = await manager.findOne(TripPricing, {
        where: { tripId: trip.id },
      });
      trip.pricing = pricing ?? undefined;
      if (trip.driverId === passengerId) {
        throw new BadRequestException('Tài xế không thể tự đặt chỗ trên chuyến đi của chính mình');
      }
      if (trip.status !== TripStatus.PUBLISHED) {
        throw new BadRequestException('Chuyến đi hiện không tiếp nhận đặt chỗ mới');
      }
      if (new Date(trip.departureTime).getTime() <= Date.now()) {
        throw new BadRequestException('Chuyến đi đã đến hoặc qua giờ khởi hành');
      }
      if (trip.availableSeats < input.seatsBooked) {
        throw new BadRequestException(
          `Không đủ ghế trống. Chuyến đi hiện chỉ còn ${trip.availableSeats} chỗ.`,
        );
      }

      // 2. Kiểm tra điểm đón và điểm trả hợp lệ
      const pickup = await manager.findOne(TripStop, {
        where: { id: input.pickupStopId, tripId: input.tripId },
      });
      const dropoff = await manager.findOne(TripStop, {
        where: { id: input.dropoffStopId, tripId: input.tripId },
      });

      if (!pickup || !dropoff) {
        throw new BadRequestException('Điểm đón hoặc điểm trả không thuộc lộ trình chuyến đi');
      }
      if (pickup.sequenceOrder >= dropoff.sequenceOrder) {
        throw new BadRequestException('Điểm đón phải nằm trước điểm trả trên lộ trình');
      }

      // 3. Tính tiền dự kiến
      const baseCost = Number(trip.pricing?.baseCostPerKm ?? 5000);
      const totalEstimatedFare = Number(trip.pricing?.totalEstimatedFare ?? 0);
      // Chia tỷ lệ quãng đường hoặc lấy giá trần chia sẻ
      const totalAmount = totalEstimatedFare > 0
        ? Math.round(totalEstimatedFare * input.seatsBooked)
        : Math.round(baseCost * Number(trip.totalDistanceKm) * input.seatsBooked);

      // 4. Nếu là instant booking -> xác nhận luôn, trừ ghế ngay
      const isInstant = trip.isInstantBooking;
      const initialStatus = isInstant ? BookingStatus.CONFIRMED : BookingStatus.PENDING;

      trip.availableSeats -= input.seatsBooked;
      await manager.save(trip);

      const booking = manager.create(Booking, {
        bookingCode: this.generateBookingCode(),
        tripId: trip.id,
        passengerId,
        pickupStopId: pickup.id,
        dropoffStopId: dropoff.id,
        seatsBooked: input.seatsBooked,
        totalAmount,
        status: initialStatus,
        confirmedAt: isInstant ? new Date() : undefined,
      });

      return manager.save(booking);
    });
  }

  async respondBooking(driverId: string, input: RespondBookingInput): Promise<Booking> {
    return this.dataSource.transaction(async (manager) => {
      const booking = await manager.findOne(Booking, {
        where: { id: input.bookingId },
        relations: ['trip'],
      });

      if (!booking) throw new NotFoundException('Không tìm thấy yêu cầu đặt chỗ');
      if (booking.trip?.driverId !== driverId) {
        throw new ForbiddenException('Chỉ tài xế của chuyến đi mới có thể phản hồi yêu cầu này');
      }
      if (booking.status !== BookingStatus.PENDING) {
        throw new BadRequestException('Yêu cầu đặt chỗ này đã được xử lý từ trước');
      }

      const trip = await manager.findOne(Trip, {
        where: { id: booking.tripId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!trip) throw new NotFoundException('Không tìm thấy chuyến đi');

      if (input.decision === BookingDecision.ACCEPT) {
        booking.status = BookingStatus.CONFIRMED;
        booking.confirmedAt = new Date();
      } else {
        booking.status = BookingStatus.REJECTED;
        booking.cancellationReason = input.reason || 'Tài xế từ chối yêu cầu';
        booking.cancelledBy = driverId;
        // Hoàn lại ghế trống khi từ chối
        trip.availableSeats += booking.seatsBooked;
        await manager.save(trip);
      }

      return manager.save(booking);
    });
  }

  async cancelBooking(userId: string, input: CancelBookingInput): Promise<Booking> {
    return this.dataSource.transaction(async (manager) => {
      const booking = await manager.findOne(Booking, {
        where: { id: input.bookingId },
        relations: ['trip'],
      });

      if (!booking) throw new NotFoundException('Không tìm thấy thông tin đặt chỗ');
      const isPassenger = booking.passengerId === userId;
      const isDriver = booking.trip?.driverId === userId;

      if (!isPassenger && !isDriver) {
        throw new ForbiddenException('Bạn không có quyền hủy chuyến đi này');
      }

      if (
        booking.status === BookingStatus.CANCELLED ||
        booking.status === BookingStatus.COMPLETED ||
        booking.status === BookingStatus.REJECTED
      ) {
        throw new BadRequestException('Không thể hủy chuyến đi ở trạng thái hiện tại');
      }

      const trip = await manager.findOne(Trip, {
        where: { id: booking.tripId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!trip) throw new NotFoundException('Không tìm thấy chuyến đi');

      const wasOccupyingSeats =
        booking.status === BookingStatus.PENDING || booking.status === BookingStatus.CONFIRMED;

      booking.status = BookingStatus.CANCELLED;
      booking.cancelledAt = new Date();
      booking.cancelledBy = userId;
      booking.cancellationReason = input.reason || (isPassenger ? 'Hành khách hủy' : 'Tài xế hủy');

      if (wasOccupyingSeats) {
        trip.availableSeats = Math.min(
          trip.totalSeatsOffered,
          trip.availableSeats + booking.seatsBooked,
        );
        await manager.save(trip);
      }

      return manager.save(booking);
    });
  }

  async confirmPickup(driverId: string, bookingId: string): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
      relations: ['trip'],
    });

    if (!booking) throw new NotFoundException('Không tìm thấy thông tin đặt chỗ');
    if (booking.trip?.driverId !== driverId) {
      throw new ForbiddenException('Chỉ tài xế của chuyến đi mới có thể xác nhận đón khách');
    }
    if (booking.status !== BookingStatus.CONFIRMED) {
      throw new BadRequestException('Chỉ có thể đón khách khi yêu cầu đặt chỗ đã được xác nhận');
    }

    booking.status = BookingStatus.IN_PROGRESS;
    return this.bookingRepo.save(booking);
  }

  async confirmDropoff(driverId: string, bookingId: string): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
      relations: ['trip'],
    });

    if (!booking) throw new NotFoundException('Không tìm thấy thông tin đặt chỗ');
    if (booking.trip?.driverId !== driverId) {
      throw new ForbiddenException('Chỉ tài xế của chuyến đi mới có thể xác nhận trả khách');
    }
    if (booking.status !== BookingStatus.IN_PROGRESS && booking.status !== BookingStatus.CONFIRMED) {
      throw new BadRequestException('Hành khách chưa lên xe hoặc đã kết thúc chuyến');
    }

    booking.status = BookingStatus.COMPLETED;
    booking.completedAt = new Date();
    return this.bookingRepo.save(booking);
  }

  async findMyRatingForBooking(bookingId: string, userId: string): Promise<number | null> {
    const review = await this.dataSource.getRepository(Review).findOne({
      where: { bookingId, reviewerId: userId },
    });
    return review?.rating ?? null;
  }
}
