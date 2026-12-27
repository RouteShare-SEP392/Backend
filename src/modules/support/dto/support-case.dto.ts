import {
  Field,
  GraphQLISODateTime,
  ID,
  InputType,
  Int,
  ObjectType,
} from "@nestjs/graphql";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import { ConductRule } from "../../conduct/conduct.dto";
import { UserStatus } from "../../users/enums/user-status.enum";

@InputType()
export class SubmitSupportCaseInput {
  @Field(() => ID, { nullable: true })
  @IsOptional()
  @IsUUID()
  bookingId?: string;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() tripId?: string;
  @Field(() => ID) @IsUUID() clientRequestId: string;
  @Field() @IsString() @MaxLength(80) issueKey: string;
  @Field() @IsString() @MaxLength(2000) answer: string;
  @Field(() => [String], { nullable: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(512, { each: true })
  photoKeys?: string[];
}

@ObjectType()
export class SupportSubjectSummary {
  @Field() departure: string;
  @Field(() => String, { nullable: true }) pickup: string | null;
  @Field(() => String, { nullable: true }) dropoff: string | null;
  @Field() role: string;
}

@ObjectType()
export class SupportCase {
  @Field(() => ID) id: string;
  @Field(() => ID, { nullable: true }) bookingId: string | null;
  @Field(() => ID, { nullable: true }) tripId: string | null;
  @Field() issueLabel: string;
  @Field() prompt: string;
  @Field() answer: string;
  @Field(() => [String], { nullable: true }) photoUrls?: string[];
  @Field() status: string;
  @Field(() => GraphQLISODateTime) createdAt: Date;
  @Field(() => [SupportResponse]) responses: SupportResponse[];
  @Field(() => SupportSubjectSummary) subject: SupportSubjectSummary;
}

@ObjectType()
export class SupportResponse {
  @Field() response: string;
  @Field(() => GraphQLISODateTime) createdAt: Date;
}

@ObjectType()
export class AdminSupportCase extends SupportCase {
  @Field(() => ID) reporterId: string;
  @Field(() => ID, { nullable: true }) assignedAdminId: string | null;
  @Field() handlingIssueKey: string;
  @Field(() => Int) priority: number;
}

@ObjectType()
export class SupportHandlingEvent {
  @Field() kind: string;
  @Field(() => ID) actorId: string;
  @Field(() => String, { nullable: true }) response: string | null;
  @Field(() => String, { nullable: true }) internalNote: string | null;
  @Field(() => ID, { nullable: true }) relatedCaseId: string | null;
  @Field(() => GraphQLISODateTime) createdAt: Date;
}

@ObjectType()
export class SupportConductGuidance {
  @Field(() => String, { nullable: true }) reportedRole: string | null;
  @Field() note: string;
  @Field(() => [ConductRule]) rules: ConductRule[];
}

@ObjectType()
export class SupportConductDecision {
  @Field(() => ID) id: string;
  @Field() code: string;
  @Field() title: string;
  @Field(() => Int) delta: number;
  @Field() reversed: boolean;
}

@ObjectType()
export class AdminSupportCaseDetail extends AdminSupportCase {
  @Field(() => SupportConductDecision, { nullable: true }) conductDecision: SupportConductDecision | null;
  @Field(() => ID, { nullable: true }) conductSubjectId: string | null;
  @Field(() => String, { nullable: true }) conductSubjectName: string | null;
  @Field(() => UserStatus, { nullable: true }) conductSubjectStatus: UserStatus | null;
  @Field(() => SupportConductGuidance) conductGuidance: SupportConductGuidance;
  @Field(() => Boolean, { nullable: true }) photoLinksUnavailable?: boolean;
  @Field(() => ID, { nullable: true }) subjectTripId: string | null;
  @Field(() => String, { nullable: true }) bookingStatus: string | null;
  @Field(() => String, { nullable: true }) bookingCode: string | null;
  @Field(() => String, { nullable: true }) reporterName: string | null;
  @Field(() => String, { nullable: true }) callbackPhone: string | null;
  @Field(() => [SupportHandlingEvent]) history: SupportHandlingEvent[];
  @Field(() => [SupportJourneyEvent]) journeyEvents: SupportJourneyEvent[];
  @Field(() => [SupportTimelineEntry]) timeline: SupportTimelineEntry[];
  @Field(() => [SupportEvidenceMessage]) messages: SupportEvidenceMessage[];
  @Field(() => [SupportEvidenceMessage])
  savedEvidence: SupportEvidenceMessage[];
  @Field(() => String, { nullable: true }) finalizedFare: string | null;
  @Field(() => GraphQLISODateTime, { nullable: true })
  receiptConfirmedAt: Date | null;
  @Field(() => [ID]) relatedCaseIds: string[];
  @Field(() => [SupportRelatedBooking])
  relatedBookings: SupportRelatedBooking[];
}

@ObjectType()
export class SupportRelatedBooking {
  @Field(() => ID) id: string;
  @Field() passengerName: string;
  @Field() pickup: string;
  @Field() dropoff: string;
  @Field(() => GraphQLISODateTime) plannedPickupAt: Date;
}

@ObjectType()
export class SupportAdmin {
  @Field(() => ID) id: string;
  @Field() name: string;
}

@ObjectType()
export class SupportJourneyEvent {
  @Field() kind: string;
  @Field(() => GraphQLISODateTime) occurredAt: Date;
}

@ObjectType()
export class SupportTimelineEntry {
  @Field() kind: string;
  @Field(() => GraphQLISODateTime) occurredAt: Date;
  @Field({ description: "Mốc theo kế hoạch, chưa phải việc đã xảy ra." }) planned: boolean;
  @Field(() => String, { nullable: true }) actorRole: string | null;
  @Field(() => String, { nullable: true }) note: string | null;
}

@ObjectType()
export class SupportEvidenceMessage {
  @Field(() => ID) id: string;
  @Field(() => ID, { nullable: true }) senderId: string | null;
  @Field(() => String, { nullable: true }) body: string | null;
  @Field(() => GraphQLISODateTime) createdAt: Date;
}
