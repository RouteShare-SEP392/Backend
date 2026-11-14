import { TripPreviewService } from './services/publication/trip-preview.service';
import { PreviewTripRouteInput } from './dto/preview-trip-route.input';
import { TripRoutePreview } from './dto/trip-route-preview.dto';
import { Resolver, Query, Mutation, Args, ID } from '@nestjs/graphql';
import { GraphQLISODateTime } from '@nestjs/graphql';
import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { TripsService } from './services/trips.service';
import { TripSearchService } from './services/search/trip-search.service';
import { Trip } from './entities/trip.entity';
import { CreateTripInput } from './dto/create-trip.input';
import { SearchTripsInput } from './dto/search-trips.input';
import { TripSearchMatch } from './dto/trip-search-match.dto';
import { TripStatus } from './enums/trip-status.enum';
import { Public } from '../../common/decorators/public.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RequireApprovedDriverGuard } from '../../common/guards/require-approved-driver.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@Resolver(() => Trip)
export class TripsResolver {
  constructor(
    private readonly tripsService: TripsService,
    private readonly previewService: TripPreviewService,
    private readonly searchService: TripSearchService,
  ) {}

  @Query(() => String, { nullable: true })
  @UseGuards(GqlJwtGuard, RequireApprovedDriverGuard)
  tripScheduleConflict(
    @CurrentUser('id') driverId: string,
    @Args('vehicleId', { type: () => ID }, ParseUUIDPipe) vehicleId: string,
    @Args('departureTime', { type: () => GraphQLISODateTime }) departureTime: Date,
    @Args('arrivalTime', { type: () => GraphQLISODateTime }) arrivalTime: Date,
  ) {
    return this.tripsService.previewScheduleConflict(driverId, vehicleId, departureTime, arrivalTime);
  }

  @Query(() => [TripSearchMatch])
  @UseGuards(GqlJwtGuard)
  searchTripsForPassenger(@CurrentUser('id') passengerId: string, @Args('input') input: SearchTripsInput) {
    return this.searchService.search(input, passengerId);
  }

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
  @Query(() => [TripSearchMatch], {
    description:
      'Tìm chuyến và số ghế còn trống theo quãng đường đón–trả trên tuyến',
  })
  async searchTrips(@Args('input') input: SearchTripsInput): Promise<TripSearchMatch[]> {
    return this.searchService.search(input);
  }
}
