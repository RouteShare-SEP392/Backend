import { TripPreviewService } from './services/trip-preview.service';
import { PreviewTripRouteInput } from './dto/preview-trip-route.input';
import { TripRoutePreview } from './dto/trip-route-preview.dto';
import { Resolver, Query, Mutation, Args, ID } from '@nestjs/graphql';
import { TripsService } from './services/trips.service';
import { TripSearchService } from './services/trip-search.service';
import { Trip } from './entities/trip.entity';
import { CreateTripInput } from './dto/create-trip.input';
import { SearchTripsInput } from './dto/search-trips.input';
import { TripSearchMatch } from './dto/trip-search-match.dto';
import { TripStatus } from './enums/trip-status.enum';
import { Public } from '../../common/decorators/public.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { OptionalGqlJwtGuard } from '../../common/guards/optional-gql-jwt.guard';
import { RequireApprovedDriverGuard } from '../../common/guards/require-approved-driver.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PassengerSearchBehaviorService } from './services/passenger-search-behavior.service';
import { PassengerSearchBehaviorProfile } from './dto/passenger-search-behavior.dto';
import { UseGuards } from '@nestjs/common';

@Resolver(() => Trip)
export class TripsResolver {
  constructor(
    private readonly tripsService: TripsService,
    private readonly previewService: TripPreviewService,
    private readonly searchService: TripSearchService,
    private readonly passengerBehavior: PassengerSearchBehaviorService,
  ) {}

  @Query(() => TripRoutePreview, {
    description: 'Xem tuyến và lịch dự kiến qua các điểm dừng nghỉ',
  })
  @UseGuards(GqlJwtGuard)
  previewTripRoute(@CurrentUser('id') userId: string, @Args('input') input: PreviewTripRouteInput) {
    return this.previewService.preview(userId, input);
  }

  @Mutation(() => Trip, {
    description: 'Tạo và đăng chuyến đi mới (Yêu cầu tài xế đã duyệt KYC)',
  })
  @UseGuards(GqlJwtGuard, RequireApprovedDriverGuard)
  async createTrip(
    @CurrentUser('id') driverId: string,
    @Args('input') input: CreateTripInput,
  ): Promise<Trip> {
    return this.tripsService.createTrip(driverId, input);
  }

  @Query(() => [Trip], {
    description: 'Danh sách chuyến đi của tài xế hiện tại',
  })
  @UseGuards(GqlJwtGuard)
  async myPublishedTrips(
    @CurrentUser('id') driverId: string,
    @Args('status', { type: () => TripStatus, nullable: true })
    status?: TripStatus,
  ): Promise<Trip[]> {
    return this.tripsService.findMyTrips(driverId, status);
  }

  @Query(() => Trip, { description: 'Chi tiết chuyến đi' })
  async tripDetail(@Args('id', { type: () => ID }) id: string): Promise<Trip> {
    return this.tripsService.findTripById(id);
  }

  @Public()
  @UseGuards(OptionalGqlJwtGuard)
  @Query(() => [TripSearchMatch], {
    description:
      'Tìm chuyến và số ghế còn trống theo quãng đường đón–trả trên tuyến',
  })
  async searchTrips(
    @Args('input') input: SearchTripsInput,
    @CurrentUser('id') passengerId?: string | null,
  ): Promise<TripSearchMatch[]> {
    return this.searchService.search(input, passengerId);
  }

  @Query(() => PassengerSearchBehaviorProfile, {
    nullable: true,
    description:
      'Hồ sơ thói quen tìm xe từ các chuyến đã đặt gần đây (dùng cho gợi ý UI)',
  })
  @UseGuards(GqlJwtGuard)
  async myPassengerSearchBehavior(
    @CurrentUser('id') passengerId: string,
  ): Promise<PassengerSearchBehaviorProfile | null> {
    const enabled = await this.passengerBehavior.isEnabled();
    const historyLimit = await this.passengerBehavior.historyLimit();
    const profile = await this.passengerBehavior.loadProfile(passengerId);
    if (!profile) {
      if (!enabled) {
        return {
          sampleCount: 0,
          historyLimit,
          enabled: false,
          centroidPickupLat: 0,
          centroidPickupLng: 0,
          centroidDropoffLat: 0,
          centroidDropoffLng: 0,
          medianSeats: 1,
          medianPickupHourVn: 0,
        };
      }
      return null;
    }
    return { ...profile, historyLimit, enabled };
  }
}
