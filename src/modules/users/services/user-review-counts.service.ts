import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

export interface UserReviewCounts {
  driver: number;
  passenger: number;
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
        const rows: { id: string; driver: string; passenger: string }[] =
          await this.db.query(
            `SELECT reviewee_id AS id,
           count(*) FILTER (WHERE role='AS_DRIVER') AS driver,
           count(*) FILTER (WHERE role='AS_PASSENGER') AS passenger
           FROM reviews WHERE reviewee_id=ANY($1::uuid[]) AND rating BETWEEN 1 AND 5
           GROUP BY reviewee_id`,
            [[...batch.keys()]],
          );
        const counts = new Map(
          rows.map((r) => [
            r.id,
            { driver: Number(r.driver), passenger: Number(r.passenger) },
          ]),
        );
        for (const [id, task] of batch)
          task.resolve(counts.get(id) ?? { driver: 0, passenger: 0 });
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
