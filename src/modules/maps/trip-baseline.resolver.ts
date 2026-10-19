import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { TripBaselineService } from './services/trip-baseline.service';
import { PrepareTripBaselineInput } from './dto/prepare-trip-baseline.input';
import { TripBaselineView } from './dto/trip-baseline.dto';
@Resolver()
@UseGuards(GqlJwtGuard)
export class TripBaselineResolver {
  constructor(private readonly baseline: TripBaselineService) {}
  @Query(() => TripBaselineView, { description: 'Chuẩn bị tuyến gốc để chọn điểm nghỉ' })
  prepareTripBaseline(
    @CurrentUser('id') userId: string,
    @Args('input') input: PrepareTripBaselineInput,
  ) {
    return this.baseline.prepare(userId, input);
  }
  @Query(() => TripBaselineView, {
    description: 'Lấy tuyến đã xác nhận và giới hạn điểm nghỉ hiện tại',
  })
  tripBaseline(
    @CurrentUser('id') userId: string,
    @Args('baselineRouteId', { type: () => ID }) id: string,
  ) {
    return this.baseline.getView(userId, id);
  }
}
