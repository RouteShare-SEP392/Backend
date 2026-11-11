import { UseGuards } from '@nestjs/common';
import { Args, Query, Resolver } from '@nestjs/graphql';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../users/enums/user-role.enum';
import { RecurringAuditService } from './services/recurring/recurring-audit.service';
import { TripAuditFilter } from './dto/trip-change-audit.dto';
import { RecurringEnrollmentActionAuditPage, RecurringWorkAuditPage } from './dto/recurring-audit.dto';
@Resolver()
@UseGuards(GqlJwtGuard,RolesGuard)
@Roles(UserRole.ADMIN)
export class RecurringAdminResolver {
  constructor(private readonly audit:RecurringAuditService) {}
  @Query(()=>RecurringEnrollmentActionAuditPage)
  adminRecurringEnrollmentChanges(@CurrentUser('role') role:UserRole,@Args('filter',{nullable:true}) filter?:TripAuditFilter) {
    return this.audit.enrollmentChanges(role,filter??{});
  }
  @Query(()=>RecurringWorkAuditPage)
  adminRecurringWork(@CurrentUser('role') role:UserRole,@Args('filter',{nullable:true}) filter?:TripAuditFilter) {
    return this.audit.work(role,filter??{});
  }
}
