import { UseGuards } from '@nestjs/common';
import { Args, ID, Int, Query, Mutation, Resolver } from '@nestjs/graphql';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RequireApprovedDriverGuard } from '../../common/guards/require-approved-driver.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RecurringEnrollmentService } from './services/recurring/recurring-enrollment.service';
import { ChangeRecurringEnrollmentModeInput, EnrollmentMutationInput, RejectRecurringEnrollmentInput, RenewRecurringConsentInput, RequestRecurringEnrollmentInput, RecurringInvitationActionInput, SkipRecurringDatesInput, CancelRecurringBookingsInput } from './dto/recurring-enrollment.input';
import { RecurringEnrollmentView, RecurringEnrollmentOutcomeView, RecurringCancellationPreviewView, RecurringCancellationResultView } from './dto/recurring-enrollment.dto';
import { RecurringBookingService } from './services/recurring/recurring-booking.service';

@Resolver()
@UseGuards(GqlJwtGuard)
export class RecurringEnrollmentsResolver {
  constructor(private readonly enrollments:RecurringEnrollmentService,private readonly bookings:RecurringBookingService) {}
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
}
