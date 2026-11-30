import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
@ObjectType()
export class RecurringNoticeEvidenceView {
  @Field() scope:string;
  @Field(()=>Int) inboxCount:number;
  @Field(()=>Int) providerAcceptedCount:number;
  @Field(()=>Int) readCount:number;
}
@ObjectType()
export class RecurringEnrollmentActionAudit {
  @Field(()=>ID) id:string;
  @Field(()=>ID) enrollmentId:string;
  @Field(()=>ID) templateId:string;
  @Field(()=>ID) actorId:string;
  @Field() actorName:string;
  @Field() operation:string;
  @Field(()=>Date) createdAt:Date;
  @Field({nullable:true}) beforeJson?:string;
  @Field() afterJson:string;
  @Field() resultJson:string;
  @Field(() => String, { nullable: true }) previousStatus?: string;
  @Field(() => String, { nullable: true }) nextStatus?: string;
  @Field(() => [Int], { nullable: true }) approvedWeekdays?: number[];
  @Field(() => [Int], { nullable: true }) pendingWeekdays?: number[];
  @Field(()=>RecurringNoticeEvidenceView) notices:RecurringNoticeEvidenceView;
}
@ObjectType()
export class RecurringEnrollmentActionAuditPage {
  @Field(()=>[RecurringEnrollmentActionAudit]) items:RecurringEnrollmentActionAudit[];
  @Field() hasNextPage:boolean;
  @Field({nullable:true}) endCursor?:string;
}
@ObjectType()
export class RecurringWorkAudit {
  @Field(()=>ID) id:string;
  @Field(()=>ID) templateId:string;
  @Field(()=>ID,{nullable:true}) enrollmentId?:string;
  @Field(()=>ID,{nullable:true}) occurrenceId?:string;
  @Field() kind:string;
  @Field() state:string;
  @Field(()=>[String]) dates:string[];
  @Field(()=>Int) templateVersion:number;
  @Field(()=>Int) authorizationVersion:number;
  @Field(()=>Date) createdAt:Date;
  @Field(()=>Date) dueAt:Date;
  @Field(()=>Date) retryAt:Date;
  @Field(()=>Int) attempts:number;
  @Field({nullable:true}) lastErrorCode?:string;
  @Field({nullable:true}) resultJson?:string;
  @Field(()=>RecurringNoticeEvidenceView) notices:RecurringNoticeEvidenceView;
}
@ObjectType()
export class RecurringWorkAuditPage {
  @Field(()=>[RecurringWorkAudit]) items:RecurringWorkAudit[];
  @Field() hasNextPage:boolean;
  @Field({nullable:true}) endCursor?:string;
}
