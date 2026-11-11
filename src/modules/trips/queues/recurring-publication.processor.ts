import { Injectable } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { RECURRING_PUBLICATION_QUEUE } from './recurring-publication.queue';
import { RecurringAutomationService } from '../services/recurring/recurring-automation.service';
import { RecurringWorkOutboxService } from '../services/recurring/recurring-work-outbox.service';
import { RecurringWorkKind } from '../recurring-work.types';
@Injectable()
@Processor(RECURRING_PUBLICATION_QUEUE)
export class RecurringPublicationProcessor extends WorkerHost {
  constructor(private readonly automation:RecurringAutomationService,private readonly outbox:RecurringWorkOutboxService){super();}
  async process(job:Job<{workId:string}>):Promise<unknown> {
    try {
      if(!job.data?.workId)throw new Error();
      const work=await this.outbox.read(job.data.workId);
      if(work?.kind===RecurringWorkKind.GENERATE_BATCH)return await this.automation.generate(work.id);
      if(work?.kind===RecurringWorkKind.SEND_PUBLICATION_REMINDER)return await this.automation.sendPublicationReminder(work.id);
      throw new Error();
    } catch {throw new Error('Chưa hoàn tất công việc định kỳ; hệ thống sẽ phục hồi từ dữ liệu đã lưu.');}
  }
}
