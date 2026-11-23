import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

export interface UserReviewCounts {
  driver: number;
  passenger: number;
  completedTrips: number;
}
export type ReviewCountsLoader = (id: string) => Promise<UserReviewCounts>;
export interface ReviewCountsContext {
  userReviewCounts?: ReviewCountsLoader;
}

@Injectable()
export class UserReviewCountsService {
  constructor(private readonly db: DataSource) {}

  /** Instantiate once per GraphQL context, never cache another request's counts. */
  createLoader(): ReviewCountsLoader {
    const cache = new Map<string, Promise<UserReviewCounts>>();
    type Pending = {
      resolve: (value: UserReviewCounts) => void;
      reject: (reason: unknown) => void;
    };
    let pending = new Map<string, Pending>();
    let scheduled = false;
    const flush = async () => {
      const batch = pending;
      pending = new Map();
      scheduled = false;
      try {
        const rows: { id: string; driver: string | null; passenger: string | null; completedTrips: string | null }[] =
          await this.db.query(
            `WITH review_counts AS (
               SELECT reviewee_id,
                 count(*) FILTER (WHERE role = 'AS_DRIVER') AS driver,
                 count(*) FILTER (WHERE role = 'AS_PASSENGER') AS passenger
               FROM reviews WHERE reviewee_id = ANY($1::uuid[]) AND rating BETWEEN 1 AND 5
               GROUP BY reviewee_id
             ), trip_counts AS (
               SELECT driver_id, count(*) AS completed
               FROM trips WHERE driver_id = ANY($1::uuid[]) AND status = 'COMPLETED'
               GROUP BY driver_id
             )
             SELECT requested.id, r.driver, r.passenger, t.completed AS "completedTrips"
             FROM unnest($1::uuid[]) AS requested(id)
             LEFT JOIN review_counts r ON r.reviewee_id = requested.id
             LEFT JOIN trip_counts t ON t.driver_id = requested.id`,
            [[...batch.keys()]],
          );
        const counts = new Map(
          rows.map((r) => [
            r.id,
            { driver: Number(r.driver), passenger: Number(r.passenger), completedTrips: Number(r.completedTrips) },
          ]),
        );
        for (const [id, task] of batch)
          task.resolve(counts.get(id) ?? { driver: 0, passenger: 0, completedTrips: 0 });
      } catch (error) {
        for (const task of batch.values()) task.reject(error);
      }
    };
    return (id) => {
      let result = cache.get(id);
      if (!result) {
        result = new Promise<UserReviewCounts>((resolve, reject) =>
          pending.set(id, { resolve, reject }),
        );
        cache.set(id, result);
        if (!scheduled) {
          scheduled = true;
          queueMicrotask(() => void flush());
        }
      }
      return result;
    };
  }
}
