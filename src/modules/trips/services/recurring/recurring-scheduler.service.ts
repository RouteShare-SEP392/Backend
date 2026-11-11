import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { RecurringAutomationService } from './recurring-automation.service';
import { RECURRING_WORK_SCAN_MS } from './recurring-work-policy';
@Injectable()
export class RecurringSchedulerService implements OnModuleInit,OnModuleDestroy {
  private readonly logger=new Logger(RecurringSchedulerService.name);
  private timer?:NodeJS.Timeout;
  private running=false;
  constructor(private readonly automation:RecurringAutomationService) {}
  onModuleInit():void {void this.scan();this.timer=setInterval(()=>void this.scan(),RECURRING_WORK_SCAN_MS);this.timer.unref();}
  onModuleDestroy():void {if(this.timer) clearInterval(this.timer);}
  async scan():Promise<void> {
    if(this.running)return;this.running=true;
    try {await this.automation.scheduleDue();}
    catch {this.logger.warn('Chưa kiểm tra được lịch định kỳ; PostgreSQL giữ lần kiểm tra để phục hồi.');}
    finally {this.running=false;}
  }
}
