import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SettingsService } from '../../settings/services/settings.service';
import {
  BehaviorTripRecord,
  buildPassengerBehaviorProfile,
  PassengerBehaviorProfile,
  scoreBehaviorMatch,
  BehaviorMatchInput,
} from '../engines/passenger-search-behavior.engine';

@Injectable()
export class PassengerSearchBehaviorService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settingsService: SettingsService,
  ) {}

  async isEnabled(): Promise<boolean> {
    const settings = await this.settingsService.getAppSettings();
    return settings.behaviorSearchEnabled === 1;
  }

  async historyLimit(): Promise<number> {
    const settings = await this.settingsService.getAppSettings();
    return settings.behaviorSearchHistoryLimit;
  }

  async loadProfile(passengerId: string): Promise<PassengerBehaviorProfile | null> {
    if (!(await this.isEnabled())) return null;
    const limit = await this.historyLimit();
    const rows = await this.dataSource.query(
      `SELECT ST_Y(b.pickup_location) AS "pickupLatitude",
              ST_X(b.pickup_location) AS "pickupLongitude",
              ST_Y(b.dropoff_location) AS "dropoffLatitude",
              ST_X(b.dropoff_location) AS "dropoffLongitude",
              b.seats_booked AS "seatsBooked",
              b.planned_pickup_time AS "plannedPickupTime"
       FROM bookings b
       WHERE b.passenger_id = $1
         AND b.status IN ('CONFIRMED','COMPLETED')
       ORDER BY COALESCE(b.completed_at, b.confirmed_at, b.requested_at) DESC
       LIMIT $2`,
      [passengerId, limit],
    );
    const records: BehaviorTripRecord[] = rows.map((row: any) => ({
      pickupLatitude: Number(row.pickupLatitude),
      pickupLongitude: Number(row.pickupLongitude),
      dropoffLatitude: Number(row.dropoffLatitude),
      dropoffLongitude: Number(row.dropoffLongitude),
      seatsBooked: Number(row.seatsBooked),
      plannedPickupTime: new Date(row.plannedPickupTime),
    }));
    return buildPassengerBehaviorProfile(records);
  }

  rankMatches<T extends Omit<BehaviorMatchInput, 'seatsNeeded'>>(
    profile: PassengerBehaviorProfile | null,
    matches: T[],
    seatsNeeded: number,
  ): (T & { behaviorPersonalizationScore?: number; isBehaviorRecommended?: boolean })[] {
    if (!profile || profile.sampleCount === 0) return matches;
    const scored = matches.map((match) => ({
      ...match,
      behaviorPersonalizationScore: scoreBehaviorMatch(profile, { ...match, seatsNeeded }),
    }));
    scored.sort((a, b) => (b.behaviorPersonalizationScore ?? 0) - (a.behaviorPersonalizationScore ?? 0));
    const top = scored[0]?.behaviorPersonalizationScore;
    return scored.map((match, index) => ({
      ...match,
      isBehaviorRecommended: index < 3 && (match.behaviorPersonalizationScore ?? -Infinity) >= (top ?? 0) - 5,
    }));
  }
}
