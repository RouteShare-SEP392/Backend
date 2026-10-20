import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { Review } from '../entities/review.entity';
import { ReviewRole } from '../enums/review-role.enum';
import { CreateReviewInput } from '../dto/create-review.input';
import { Booking } from '../../bookings/entities/booking.entity';
import { BookingStatus } from '../../bookings/enums/booking-status.enum';
import { TripStatus } from '../../trips/enums/trip-status.enum';
import { User } from '../../users/entities/user.entity';

@Injectable()
export class ReviewsService {
  constructor(
    @InjectRepository(Review)
    private readonly reviewRepo: Repository<Review>,
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    private readonly dataSource: DataSource,
  ) {}

  async findTripReviews(tripId: string): Promise<Review[]> {
    return this.reviewRepo.find({
      where: { tripId },
      relations: ['reviewer', 'reviewee'],
      order: { createdAt: 'DESC' },
    });
  }

  async findUserReviews(userId: string): Promise<Review[]> {
    return this.reviewRepo.find({
      where: { revieweeId: userId },
      relations: ['reviewer'],
      order: { createdAt: 'DESC' },
    });
  }

  async createReview(reviewerId: string, input: CreateReviewInput): Promise<Review> {
    return this.dataSource.transaction(async (manager) => {
      // 1. Kiểm tra booking
      const booking = await manager.findOne(Booking, {
        where: { id: input.bookingId },
        relations: ['trip'],
      });

      if (!booking) throw new NotFoundException('Không tìm thấy thông tin đặt chỗ');

      const trip = booking.trip;
      if (!trip) throw new NotFoundException('Không tìm thấy thông tin chuyến đi');

      // Chuyến phải hoàn thành mới được đánh giá
      const isTripCompleted =
        trip.status === TripStatus.COMPLETED || booking.status === BookingStatus.COMPLETED;
      if (!isTripCompleted) {
        throw new BadRequestException('Chỉ có thể đánh giá sau khi chuyến đi đã hoàn thành');
      }

      // Xác định vai trò: Khách đánh giá Tài xế hoặc ngược lại
      const isPassenger = booking.passengerId === reviewerId;
      const isDriver = trip.driverId === reviewerId;

      if (!isPassenger && !isDriver) {
        throw new ForbiddenException('Bạn không tham gia chuyến đi này');
      }

      const revieweeId = isPassenger ? trip.driverId : booking.passengerId;
      const role = isPassenger
        ? ReviewRole.PASSENGER_TO_DRIVER
        : ReviewRole.DRIVER_TO_PASSENGER;

      // Kiểm tra đã đánh giá chưa
      const existing = await manager.findOne(Review, {
        where: { bookingId: input.bookingId, reviewerId },
      });
      if (existing) {
        throw new BadRequestException('Bạn đã gửi đánh giá cho chuyến đi này rồi');
      }

      // 2. Tạo review
      const review = manager.create(Review, {
        tripId: trip.id,
        bookingId: booking.id,
        reviewerId,
        revieweeId,
        role,
        rating: input.rating,
        comment: input.comment?.trim() || undefined,
      });

      const savedReview = await manager.save(review);

      // 3. Tính lại điểm trung bình cho reviewee
      const allReviewsForReviewee = await manager.find(Review, {
        where: { revieweeId, role },
      });

      const totalStars = allReviewsForReviewee.reduce((sum, r) => sum + r.rating, 0);
      const avgRating = Math.round((totalStars / allReviewsForReviewee.length) * 100) / 100;

      const user = await manager.findOne(User, { where: { id: revieweeId } });
      if (user) {
        if (role === ReviewRole.PASSENGER_TO_DRIVER) {
          user.ratingAsDriver = avgRating;
        } else {
          user.ratingAsPassenger = avgRating;
        }
        await manager.save(user);
      }

      return savedReview;
    });
  }
}
