export interface RouteLegData {
  id: string;
  sequence: number;
  distanceMeters: number;
  durationSeconds: number;
  coordinates: [number, number][];
}
export interface PositionSample {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  sampledAt: Date | string;
  sampleSequence: number;
  bearing?: number;
}
export interface GpsPolicy {
  activeGpsMaxAgeSeconds: number;
  activeGpsFutureSkewSeconds: number;
  activeGpsAccuracyMeters: number;
  activeOffRouteMeters: number;
}
export interface RouteProgress extends PositionSample {
  quality: string;
  routeLegId: string;
  fraction: number;
  routeMeters: number;
  previousRouteMeters?: number;
  restId?: string;
  restArrivedAt?: string;
  receivedAt: Date | string;
}
export const distanceMeters = (a: [number, number], b: [number, number]) => {
  const k = Math.PI / 180,
    lat = ((a[1] + b[1]) / 2) * k;
  return Math.hypot(
    (a[0] - b[0]) * k * 6371000 * Math.cos(lat),
    (a[1] - b[1]) * k * 6371000,
  );
};
export function isUsable(
  p: RouteProgress | null,
  policy: GpsPolicy,
  now: number,
): p is RouteProgress {
  return (
    !!p &&
    p.quality === "USABLE" &&
    now - new Date(p.sampledAt).getTime() <=
      policy.activeGpsMaxAgeSeconds * 1000 &&
    new Date(p.sampledAt).getTime() <=
      now + policy.activeGpsFutureSkewSeconds * 1000
  );
}
export function hasPassed(
  p: RouteProgress | null,
  pickupMeters: number,
  margin: number,
  policy: GpsPolicy,
  now: number,
): boolean {
  return (
    isUsable(p, policy, now) &&
    p.routeMeters > pickupMeters + margin &&
    (p.previousRouteMeters ?? -Infinity) > pickupMeters + margin
  );
}
export function projectProgress(
  legs: RouteLegData[],
  previous: RouteProgress | null,
  sample: PositionSample,
  policy: GpsPolicy,
  now: number,
): RouteProgress {
  const base: RouteProgress = {
    ...sample,
    quality: "STALE",
    routeLegId: "",
    fraction: 0,
    routeMeters: 0,
    receivedAt: new Date(now),
  };
  const age = now - new Date(sample.sampledAt).getTime();
  if (
    !Number.isFinite(age) ||
    age > policy.activeGpsMaxAgeSeconds * 1000 ||
    age < -policy.activeGpsFutureSkewSeconds * 1000 ||
    sample.accuracyMeters > policy.activeGpsAccuracyMeters
  )
    return base;
  if (
    previous &&
    (sample.sampleSequence <= previous.sampleSequence ||
      new Date(sample.sampledAt).getTime() <=
        new Date(previous.sampledAt).getTime())
  )
    return base;
  const anchor = previous?.quality === "USABLE" ? previous : null;
  const candidates: Array<{
    distance: number;
    routeMeters: number;
    routeLegId: string;
    fraction: number;
  }> = [];
  let routePrefix = 0;
  for (const leg of legs) {
    const lengths = leg.coordinates
      .slice(1)
      // Fractions must match ST_Length/ST_LineLocatePoint on geometry(4326).
      // Physical distance is used only for tolerances and published leg metres.
      .map((p, i) =>
        Math.hypot(p[0] - leg.coordinates[i][0], p[1] - leg.coordinates[i][1]),
      );
    const total = lengths.reduce((a, v) => a + v, 0);
    let prefix = 0;
    for (let i = 0; i < lengths.length; i++) {
      const a = leg.coordinates[i],
        z = leg.coordinates[i + 1];
      const dx = z[0] - a[0],
        dy = z[1] - a[1],
        qx = sample.longitude - a[0],
        qy = sample.latitude - a[1];
      const t = Math.max(
        0,
        Math.min(1, (qx * dx + qy * dy) / (dx * dx + dy * dy || 1)),
      );
      const fraction = (prefix + t * lengths[i]) / (total || 1),
        metres = routePrefix + fraction * leg.distanceMeters;
      const elapsed = anchor
        ? Math.max(
            0,
            (new Date(sample.sampledAt).getTime() -
              new Date(anchor!.sampledAt).getTime()) /
              1000,
          )
        : 0;
      if (
        !anchor ||
        (metres >= anchor.routeMeters - 40 &&
          metres <= anchor.routeMeters + elapsed * 55 + 100)
      )
        candidates.push({
          distance: distanceMeters(
            [sample.longitude, sample.latitude],
            [a[0] + t * (z[0] - a[0]), a[1] + t * (z[1] - a[1])],
          ),
          routeMeters: metres,
          routeLegId: leg.id,
          fraction,
        });
      prefix += lengths[i];
    }
    routePrefix += leg.distanceMeters;
  }
  candidates.sort((a, z) => a.distance - z.distance);
  const best = candidates[0];
  if (!best || best.distance > policy.activeOffRouteMeters)
    return { ...base, quality: "OFF_ROUTE" };
  if (
    candidates.some(
      (p) =>
        p.distance <= best.distance + 20 &&
        Math.abs(p.routeMeters - best.routeMeters) > 100,
    )
  ) {
    if (!anchor && best.routeMeters < 100 && best.distance < 10) {
      // Driver is starting at the origin leg; prioritize departure rather than ambiguous loop segment.
    } else {
      return { ...base, quality: "AMBIGUOUS" };
    }
  }
  return {
    ...base,
    quality: "USABLE",
    routeLegId: best.routeLegId,
    fraction: best.fraction,
    routeMeters: best.routeMeters,
    previousRouteMeters: isUsable(previous, policy, now)
      ? previous.routeMeters
      : undefined,
  };
}
