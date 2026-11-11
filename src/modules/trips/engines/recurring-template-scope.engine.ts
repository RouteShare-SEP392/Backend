import { createHash } from 'crypto';
import type { RecurringTripTemplate } from '../entities/recurring-trip-template.entity';

export function templateRouteFingerprint(template: RecurringTripTemplate): string {
  return createHash('sha256').update(JSON.stringify(template.prepared.route.legs.map(leg =>
    leg.points.map(point => [point.longitude,point.latitude])))).digest('hex');
}
