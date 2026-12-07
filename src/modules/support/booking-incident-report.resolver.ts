import { ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { Args, ID, Int, Mutation, Query, Resolver } from "@nestjs/graphql";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { UserRole } from "../users/enums/user-role.enum";
import {
  BookingIncidentReport,
  AdminIncidentReport,
  BookingIncidentReportDetail,
} from "./dto/booking-incident-report.dto";
import { IncidentHandlingService } from "./services/incident-handling.service";
import { BookingIncidentReportService } from "./services/booking-incident-report.service";

@Resolver()
export class BookingIncidentReportResolver {
  constructor(private readonly reports: BookingIncidentReportService, private readonly handling: IncidentHandlingService) {}

  @Mutation(() => Boolean)
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  claimConversationReport(@CurrentUser("id") actor: string, @Args("id", {type: () => ID}, ParseUUIDPipe) id: string) {
    return this.handling.claim(actor,id);
  }

  @Mutation(() => Boolean)
  @UseGuards(GqlJwtGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  publishConversationResult(@CurrentUser("id") actor: string, @Args("id", {type: () => ID}, ParseUUIDPipe) id: string,
    @Args("response") response: string, @Args("internalNote", {nullable:true}) note?: string) {
    return this.handling.publish(actor,id,response,note);
  }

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

  @Query(() => [AdminIncidentReport])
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
    @CurrentUser("id") actor: string,
    @Args("reportId", { type: () => ID }) reportId: string,
    @Args("messageIds", { type: () => [ID] }) messageIds: string[],
  ) {
    return this.reports.saveEvidence(reportId, messageIds, actor);
  }
}
