import { UseGuards } from '@nestjs/common';
import { Args, ID, Int, Query, Mutation, Resolver } from '@nestjs/graphql';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RequireApprovedDriverGuard } from '../../common/guards/require-approved-driver.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RecurringEnrollmentService } from './services/recurring/recurring-enrollment.service';
import { ChangeRecurringEnrollmentModeInput, EnrollmentMutationInput, RejectRecurringEnrollmentInput, RenewRecurringConsentInput, RequestRecurringEnrollmentInput, RecurringInvitationActionInput, SkipRecurringDatesInput, CancelRecurringBookingsInput } from './dto/recurring-enrollment.input';
import { RecurringEnrollmentView, RecurringEnrollmentOutcomeView, RecurringCancellationPreviewView, RecurringCancellationResultView } from './dto/recurring-enrollment.dto';
import { RecurringBookingService } from './services/recurring/recurring-booking.service';
import { RecurringEnrollmentCancellationService } from './services/recurring/recurring-enrollment-cancellation.service';

@Resolver()
@UseGuards(GqlJwtGuard)
export class RecurringEnrollmentsResolver {
  constructor(private readonly enrollments:RecurringEnrollmentService,private readonly bookings:RecurringBookingService,
    private readonly cancellations:RecurringEnrollmentCancellationService) {}
  @Mutation(()=>RecurringEnrollmentView)
  requestRecurringEnrollment(@CurrentUser('id') passengerId:string,@Args('input') input:RequestRecurringEnrollmentInput) {
    return this.enrollments.request(passengerId,input);
  }
  @Mutation(()=>RecurringEnrollmentView)
  @UseGuards(RequireApprovedDriverGuard)
  approveRecurringEnrollment(@CurrentUser('id') driverId:string,@Args('input') input:EnrollmentMutationInput) {
    return this.enrollments.approve(driverId,input);
  }
  @Mutation(()=>RecurringEnrollmentView)
  rejectRecurringEnrollment(@CurrentUser('id') driverId:string,@Args('input') input:RejectRecurringEnrollmentInput) {
    return this.enrollments.reject(driverId,input);
  }
  @Mutation(()=>RecurringEnrollmentView)
  updateRecurringEnrollmentMode(@CurrentUser('id') passengerId:string,@Args('input') input:ChangeRecurringEnrollmentModeInput) {
    return this.enrollments.changeMode(passengerId,input);
  }
  @Mutation(()=>RecurringEnrollmentView)
  renewRecurringEnrollmentConsent(@CurrentUser('id') passengerId:string,@Args('input') input:RenewRecurringConsentInput) {
    return this.enrollments.reconsent(passengerId,input);
  }
  @Mutation(()=>RecurringEnrollmentOutcomeView)
  acceptRecurringInvitation(@CurrentUser('id') passengerId:string,@Args('input') input:RecurringInvitationActionInput) {
    return this.bookings.acceptInvitation(passengerId,input);
  }
  @Mutation(()=>RecurringEnrollmentOutcomeView)
  declineRecurringInvitation(@CurrentUser('id') passengerId:string,@Args('input') input:RecurringInvitationActionInput) {
    return this.bookings.declineInvitation(passengerId,input);
  }
  @Mutation(()=>RecurringEnrollmentView)
  stopRecurringEnrollment(@CurrentUser('id') actorId:string,@Args('input') input:EnrollmentMutationInput) {
    return this.cancellations.stop(actorId,input);
  }
  @Mutation(()=>RecurringEnrollmentView)
  skipRecurringDates(@CurrentUser('id') passengerId:string,@Args('input') input:SkipRecurringDatesInput) {
    return this.cancellations.skip(passengerId,input);
  }
  @Mutation(()=>RecurringCancellationPreviewView)
  prepareRecurringCancellation(@CurrentUser('id') passengerId:string,@Args('enrollmentId',{type:()=>ID}) enrollmentId:string) {
    return this.cancellations.previewCancellation(passengerId,enrollmentId);
  }
  @Mutation(()=>RecurringCancellationResultView)
  cancelRecurringBookings(@CurrentUser('id') passengerId:string,@Args('input') input:CancelRecurringBookingsInput) {
    return this.cancellations.cancelSelected(passengerId,input);
  }
}
