import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import {
  JOB_TRIP_LIFECYCLE_RECOVERY,
  TRIP_LIFECYCLE_QUEUE,
} from '../../queues/trip-lifecycle.constants';

@Injectable()
export class TripLifecycleRecovery implements OnModuleInit {
  constructor(
    @InjectQueue(TRIP_LIFECYCLE_QUEUE) private readonly queue: Queue,
  ) {}
  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'trip-lifecycle-recovery',
      { every: 60000 },
      {
        name: JOB_TRIP_LIFECYCLE_RECOVERY,
        data: {},
        opts: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 10,
          removeOnFail: 100,
        },
      },
    );
  }
}
