import { MATCHING } from '../../../core/route-matching.config';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Field, Int, ObjectType } from '@nestjs/graphql';
import type { LatLngInput } from '../dto/lat-lng.input';

@ObjectType()
export class WalkingRoute {
  @Field(() => Int) meters: number;
  @Field(() => Int) seconds: number;
  @Field() polyline: string;
}

@Injectable()
export class WalkingService {
  constructor(private readonly config: ConfigService) {}

  // Shared by search and preview in this process. Never cache booking state.
  private readonly paths = new Map<string, { until: number; path: WalkingRoute }>();
  private readonly inFlight = new Map<string, Promise<WalkingRoute | undefined>>();

  private remember(key: string, path: WalkingRoute) {
    if (!MATCHING.searchCacheEntries || !MATCHING.searchCacheTtlSeconds) return;
    while (this.paths.size >= MATCHING.searchCacheEntries)
      this.paths.delete(this.paths.keys().next().value!);
    this.paths.set(key, { until: Date.now() + MATCHING.searchCacheTtlSeconds * 1000, path });
  }

  private async directions(
    apiKey: string,
    locations: { lat: number; lon: number }[],
    remaining: number,
  ): Promise<WalkingRoute | undefined> {
    const url = new URL('https://rsapi.goong.io/v2/direction');
    const [origin, destination] = locations.map(({ lat, lon }) => lat + ',' + lon);
    url.search = new URLSearchParams({
      origin,
      destination,
      vehicle: 'bike',
      api_key: apiKey,
    }).toString();
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(Math.min(MATCHING.searchAccessTimeoutMs, remaining)),
    });
    if (!response.ok) return;
    const route = (await response.json()).routes?.[0];
    const meters = route?.legs?.[0]?.distance?.value;
    const shape = route?.overview_polyline?.points;
    if (
      !Number.isFinite(meters) ||
      meters <= 0 ||
      typeof shape !== 'string' ||
      shape.length < 4 ||
      shape.length > 100000
    )
      return;
    return {
      meters: Math.round(meters),
      seconds: Math.ceil((meters * 60) / MATCHING.searchWalkingMetersPerMinute),
      polyline: shape,
    };
  }

  session() {
    const apiKey = this.config.get<string>('GOONG_API_KEY');
    const pending = new Map<string, Promise<WalkingRoute | undefined>>();
    const deadline = Date.now() + MATCHING.searchAccessBudgetMs;
    let active = 0;
    const queue: (() => void)[] = [];
    const load = async (key: string, locations: { lat: number; lon: number }[]) => {
      if (active >= MATCHING.searchAccessConcurrency)
        await new Promise<void>((resolve) => queue.push(resolve));
      active++;
      try {
        // Another session may have filled the cache while this leg was queued.
        const cached = this.paths.get(key);
        if (cached && cached.until > Date.now()) return cached.path;
        const remaining = deadline - Date.now();
        if (!apiKey || remaining <= 0) return;
        const shared = this.inFlight.get(key);
        if (shared) return await shared;
        const request = this.directions(apiKey, locations, remaining);
        this.inFlight.set(key, request);
        try {
          const path = await request;
          if (path) this.remember(key, path);
          return path;
        } finally {
          this.inFlight.delete(key);
        }
      } catch {
        return undefined;
      } finally {
        active--;
        queue.shift()?.();
      }
    };
    return (from: LatLngInput, to: LatLngInput) => {
      if (!apiKey) return;
      const locations = [from, to].map((p) => ({
        lat: p.latitude,
        lon: p.longitude,
      }));
      const key = JSON.stringify(locations);
      const cached = this.paths.get(key);
      if (cached && cached.until > Date.now()) return Promise.resolve(cached.path);
      if (cached) this.paths.delete(key);
      // A concurrent search already paid for this path. It must not consume
      // another session's request budget, even when its own queue is full.
      const shared = this.inFlight.get(key);
      if (shared) return shared.catch(() => undefined);
      if (!pending.has(key) && pending.size < MATCHING.searchAccessRequestLimit)
        pending.set(key, load(key, locations));
      return pending.get(key);
    };
  }
}
