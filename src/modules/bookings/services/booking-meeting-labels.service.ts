import { Injectable } from '@nestjs/common';
import { LatLngInput } from '../../maps/dto/lat-lng.input';
import { GeocodingService } from '../../maps/services/geocoding.service';

@Injectable()
export class BookingMeetingLabelsService {
  constructor(private readonly geocoding: GeocodingService) {}

  async resolve(pickup: LatLngInput, dropoff: LatLngInput) {
    const [pickupMeetingLabel, dropoffMeetingLabel] = await Promise.all([
      this.label(pickup),
      this.label(dropoff),
    ]);
    return { pickupMeetingLabel, dropoffMeetingLabel };
  }

  private async label({ latitude, longitude }: LatLngInput): Promise<string | null> {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
    try {
      const place = await this.geocoding.reverseGeocode(latitude, longitude);
      return place?.label?.trim() || place?.shortLabel?.trim() || null;
    } catch {
      return null;
    }
  }
}
