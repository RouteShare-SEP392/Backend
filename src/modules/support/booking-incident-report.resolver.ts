import { UseGuards } from "@nestjs/common";
import { Args, ID, Int, Mutation, Query, Resolver } from "@nestjs/graphql";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { UserRole } from "../users/enums/user-role.enum";
import {
  BookingIncidentReport,
  BookingIncidentReportDetail,
} from "./dto/booking-incident-report.dto";
import { BookingIncidentReportService } from "./services/booking-incident-report.service";

@Resolver()
export class BookingIncidentReportResolver {
  constructor(private readonly reports: BookingIncidentReportService) {}

  @Mutation(() => BookingIncidentReport)
  @UseGuards(GqlJwtGuard)
  reportBookingIncident(
    @CurrentUser("id") actor: string,
    @Args("bookingId", { type: () => ID }) bookingId: string,
    @Args("clientRequestId", { type: () => ID }) clientRequestId: string,
    @Args("description") description: string,
  ) {
    return this.reports.submit(actor, bookingId, clientRequestId, description);
  }

  @Mutation(() => BookingIncidentReport)
  @UseGuards(GqlJwtGuard)
  reportEnrollmentIncident(
    @CurrentUser("id") actor: string,
    @Args("enrollmentId", { type: () => ID }) enrollmentId: string,
    @Args("clientRequestId", { type: () => ID }) clientRequestId: string,
    @Args("description") description: string,
  ) {
    return this.reports.submitEnrollment(
      actor,
      enrollmentId,
      clientRequestId,
      description,
    );
  }

  @Query(() => [BookingIncidentReport])
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  adminBookingIncidentReports(
    @Args("first", { type: () => Int, defaultValue: 20 }) first: number,
    @Args("before", { type: () => ID, nullable: true }) before?: string,
  ) {
    return this.reports.list(first, before);
  }

  @Query(() => BookingIncidentReportDetail)
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  adminBookingIncidentReport(
    @Args("reportId", { type: () => ID }) reportId: string,
    @Args("messageBefore", { type: () => ID, nullable: true })
    messageBefore?: string,
  ) {
    return this.reports.detail(reportId, messageBefore);
  }

  @Mutation(() => Int)
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  saveBookingIncidentEvidence(
    @Args("reportId", { type: () => ID }) reportId: string,
    @Args("messageIds", { type: () => [ID] }) messageIds: string[],
  ) {
    return this.reports.saveEvidence(reportId, messageIds);
  }
}
