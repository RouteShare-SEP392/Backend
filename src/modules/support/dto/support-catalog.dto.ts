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
  @Field(() => String, { nullable: true }) phoneSuffix: string | null;
  @Field(() => SupportSubjectSummary) subject: SupportSubjectSummary;
  @Field(() => [SupportIssue]) issues: SupportIssue[];
}
