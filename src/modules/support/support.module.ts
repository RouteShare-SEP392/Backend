import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ChatModule } from "../chat/chat.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminSupportCaseResolver } from "./admin-support-case.resolver";
import { AdminSupportCatalogResolver } from "./admin-support-catalog.resolver";
import { AdminSupportCatalogService } from "./services/admin-support-catalog.service";
import { AdminSupportCaseService } from "./services/admin-support-case.service";
import { BookingIncidentReportResolver } from "./booking-incident-report.resolver";
import { IncidentHandlingService } from "./services/incident-handling.service";
import { BookingIncidentReportService } from "./services/booking-incident-report.service";
import { SupportCatalogService } from "./services/support-catalog.service";
import { SupportCatalogResolver } from "./support-catalog.resolver";
import { SupportCaseResolver } from "./support-case.resolver";
import { SupportCaseService } from "./services/support-case.service";

@Module({
  imports: [AuthModule, ChatModule, NotificationsModule],
  providers: [
    BookingIncidentReportResolver,
    IncidentHandlingService,
    BookingIncidentReportService,
    SupportCatalogResolver,
    SupportCatalogService,
    SupportCaseResolver,
    SupportCaseService,
    AdminSupportCaseResolver,
    AdminSupportCatalogResolver,
    AdminSupportCatalogService,
    AdminSupportCaseService,
  ],
})
export class SupportModule {}
