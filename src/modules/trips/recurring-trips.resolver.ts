import { Args, ID, Int, Mutation, Query, Resolver } from "@nestjs/graphql";
import { UseGuards } from "@nestjs/common";
import { GqlJwtGuard } from "../../common/guards/gql-jwt.guard";
import { RequireApprovedDriverGuard } from "../../common/guards/require-approved-driver.guard";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { RecurringTripsService } from "./services/recurring/recurring-trips.service";
import { RecurringTemplateDraftView } from "./dto/recurring-template-draft.dto";
import {
  ArchiveRecurringTemplateInput,
  PublishRecurringBatchInput,
  SaveRecurringTemplateInput,
  UpdateRecurringScheduleInput,
  RecurringPublicationModeInput,
} from "./dto/recurring-trips.input";
import {
  RecurringBatchPreview,
  RecurringBatchResult,
  RecurringTemplateView,
} from "./dto/recurring-trips.dto";
import { RecurringCalendarPage } from './dto/recurring-calendar.dto';
import { RecurringCalendarService } from './services/recurring/recurring-calendar.service';
import { RecurringAutomationService } from './services/recurring/recurring-automation.service';
@Resolver()
@UseGuards(GqlJwtGuard)
export class RecurringTripsResolver {
  constructor(private readonly service: RecurringTripsService,private readonly calendar:RecurringCalendarService,private readonly automation:RecurringAutomationService) {}
  @Query(()=>RecurringCalendarPage)
  recurringSchedule(@CurrentUser('id') actorId:string,@Args('templateId',{type:()=>ID}) templateId:string,
    @Args('first',{type:()=>Int,defaultValue:20}) first:number,@Args('after',{type:()=>String,nullable:true}) after?:string) {
    return this.calendar.schedule(actorId,templateId,first,after);
  }
  @Mutation(()=>RecurringTemplateView)
  setRecurringPublicationMode(@CurrentUser('id') driverId:string,@Args('input') input:RecurringPublicationModeInput) {
    return this.automation.setMode(driverId,input);
  }
  @Mutation(() => RecurringTemplateView)
  archiveRecurringTripTemplate(
    @CurrentUser("id") ownerId: string,
    @Args("input") input: ArchiveRecurringTemplateInput,
  ) {
    return this.automation.archive(ownerId, input);
  }
  @Query(() => RecurringTemplateDraftView)
  recurringTripTemplateDraft(
    @CurrentUser("id") ownerId: string,
    @Args("templateId", { type: () => ID }) templateId: string,
  ) {
    return this.service.draft(ownerId, templateId);
  }
  @Query(() => [RecurringTemplateView])
  myRecurringTripTemplates(@CurrentUser("id") ownerId: string) {
    return this.service.list(ownerId);
  }
  @Mutation(() => RecurringTemplateView)
  @UseGuards(RequireApprovedDriverGuard)
  saveRecurringTripTemplate(
    @CurrentUser("id") ownerId: string,
    @Args("input") input: SaveRecurringTemplateInput,
    @Args("id", { type: () => ID, nullable: true }) id?: string,
    @Args("expectedVersion", { type: () => Int, nullable: true })
    expectedVersion?: number,
  ) {
    return this.service.save(ownerId, input, id, expectedVersion);
  }
  @Mutation(() => RecurringTemplateView)
  updateRecurringSchedule(
    @CurrentUser("id") ownerId: string,
    @Args("input") input: UpdateRecurringScheduleInput,
  ) {
    return this.service.updateSchedule(ownerId, input);
  }
  @Query(() => RecurringBatchPreview)
  previewRecurringBatch(
    @CurrentUser("id") ownerId: string,
    @Args("templateId", { type: () => ID }) templateId: string,
  ) {
    return this.service.previewRecurringBatch(ownerId, templateId);
  }
  @Mutation(() => RecurringBatchResult)
  publishRecurringBatch(
    @CurrentUser("id") ownerId: string,
    @Args("input") input: PublishRecurringBatchInput,
  ) {
    return this.service.publishRecurringBatch(ownerId, input);
  }
}
