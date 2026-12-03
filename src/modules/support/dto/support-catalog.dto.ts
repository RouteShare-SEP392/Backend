import { Field, ID, Int, ObjectType } from "@nestjs/graphql";
import { SupportSubjectSummary } from "./support-case.dto";

@ObjectType()
export class SupportIssue {
  @Field() key: string;
  @Field() label: string;
  @Field() prompt: string;
  @Field() answerRequired: boolean;
  @Field() topicKey: string;
  @Field() topicLabel: string;
  @Field(() => Int) priority: number;
  @Field(() => ID, { nullable: true }) openCaseId: string | null;
}

@ObjectType()
export class SupportCatalog {
  @Field(() => String, { nullable: true }) bookingCode: string | null;
  @Field(() => String, { nullable: true }) counterpartName: string | null;
  @Field(() => String, { nullable: true }) phoneSuffix: string | null;
  @Field(() => SupportSubjectSummary) subject: SupportSubjectSummary;
  @Field(() => [SupportIssue]) issues: SupportIssue[];
}

@ObjectType()
export class RecentSupportSubject {
  @Field(() => ID) id: string;
  @Field() departure: string;
  @Field(() => String, { nullable: true }) pickup: string | null;
  @Field(() => String, { nullable: true }) dropoff: string | null;
  @Field(() => String, { nullable: true }) bookingCode: string | null;
}
