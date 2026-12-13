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

  // Deduplicate directed access legs within a single search or preview.
  session() {
    const apiKey = this.config.get<string>('GOONG_API_KEY');
    const pending = new Map<string, Promise<WalkingRoute | undefined>>();
    const deadline = Date.now() + 3500;
    let active = 0;
    const queue: (() => void)[] = [];
    const load = async (locations: { lat: number; lon: number }[]) => {
      if (active >= 6)
        await new Promise<void>((resolve) => queue.push(resolve));
      active++;
      try {
        const remaining = deadline - Date.now();
        if (!apiKey || remaining <= 0) return;
        const url = new URL('https://rsapi.goong.io/v2/direction');
        const [origin, destination] = locations.map(
          ({ lat, lon }) => lat + ',' + lon,
        );
        url.search = new URLSearchParams({
          origin,
          destination,
          vehicle: 'bike',
          api_key: apiKey,
        }).toString();
        const response = await fetch(url, {
          redirect: 'error',
          signal: AbortSignal.timeout(Math.min(1800, remaining)),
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
          seconds: Math.ceil((meters * 60) / 75),
          polyline: shape,
        };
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
      if (!pending.has(key) && pending.size < 48)
        pending.set(key, load(locations));
      return pending.get(key);
    };
  }
}
