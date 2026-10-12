import { ComputedRoute, RoutePoint } from './dto/route-result.dto';
import { LatLngInput } from './dto/lat-lng.input';
export interface TripBaselineRecord {
  id: string;
  ownerId: string;
  origin: LatLngInput;
  destination: LatLngInput;
  expiresAt: string;
  route: ComputedRoute & { points: RoutePoint[] };
}

export interface RouteLineString {
  type: 'LineString';
  coordinates: number[][];
}
