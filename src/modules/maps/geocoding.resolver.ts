import { Args, Float, Int, Query, Resolver } from '@nestjs/graphql';

import { GeocodingService } from './services/geocoding.service';
import { PlaceResult } from './dto/place-result.dto';

@Resolver()
export class GeocodingResolver {
  constructor(private readonly geocodingService: GeocodingService) {}

  @Query(() => [PlaceResult], {
    description: 'Tìm địa chỉ tại Việt Nam (Goong Autocomplete + Mapbox fallback)',
  })
  searchPlaces(
    @Args('query') query: string,
    @Args('limit', { type: () => Int, nullable: true, defaultValue: 8 }) limit?: number,
  ): Promise<PlaceResult[]> {
    return this.geocodingService.searchPlaces(query, limit ?? 8);
  }

  @Query(() => PlaceResult, {
    nullable: true,
    description: 'Lấy địa chỉ từ tọa độ (reverse geocoding)',
  })
  reverseGeocode(
    @Args('latitude', { type: () => Float }) latitude: number,
    @Args('longitude', { type: () => Float }) longitude: number,
  ): Promise<PlaceResult | null> {
    return this.geocodingService.reverseGeocode(latitude, longitude);
  }

  @Query(() => PlaceResult, {
    nullable: true,
    description: 'Lấy chi tiết tọa độ và địa chỉ từ placeId (Lazy Place Detail)',
  })
  placeDetail(@Args('placeId') placeId: string): Promise<PlaceResult | null> {
    return this.geocodingService.getPlaceDetail(placeId);
  }
}
