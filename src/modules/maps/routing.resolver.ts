import { Args, Query, Resolver } from '@nestjs/graphql';
import { Public } from '../../common/decorators/public.decorator';
import { LatLngInput } from './dto/lat-lng.input';
import { ComputedRoute } from './dto/route-result.dto';
import { RoutingService } from './routing.service';

@Resolver()
export class RoutingResolver {
  constructor(private readonly routingService: RoutingService) {}

  @Public()
  @Query(() => ComputedRoute, {
    description: 'Tính tuyến đường lái xe qua Goong Maps (Direction API) kèm Mapbox fallback',
  })
  computeRoute(
    @Args('origin') origin: LatLngInput,
    @Args('destination') destination: LatLngInput,
  ): Promise<ComputedRoute> {
    return this.routingService.computeRoute(origin, destination);
  }
}
