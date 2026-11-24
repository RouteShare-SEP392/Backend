import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ChatModule } from "../chat/chat.module";
import { BookingIncidentReportResolver } from "./booking-incident-report.resolver";
import { BookingIncidentReportService } from "./services/booking-incident-report.service";

@Module({
  imports: [AuthModule, ChatModule],
  providers: [BookingIncidentReportResolver, BookingIncidentReportService],
})
export class SupportModule {}
