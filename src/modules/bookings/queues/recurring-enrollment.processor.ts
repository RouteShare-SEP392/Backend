import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { RECURRING_ENROLLMENT_QUEUE } from './recurring-enrollment.queue';
import { RecurringBookingService } from '../services/recurring/recurring-booking.service';

@Processor(RECURRING_ENROLLMENT_QUEUE,{concurrency:5})
export class RecurringEnrollmentProcessor extends WorkerHost {
  constructor(private readonly bookings:RecurringBookingService) {super();}
  async process(job:Job<{workId:string}>):Promise<void> {
    try {await this.bookings.process(job.data.workId);}
    catch {throw new Error('Chưa xử lý được đăng ký định kỳ; công việc được giữ để phục hồi.');}
  }
}
