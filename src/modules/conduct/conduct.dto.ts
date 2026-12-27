import { Field, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { IsBoolean, IsInt, IsIn, Matches, Min, Max, IsEnum, IsOptional, IsUUID, Length } from 'class-validator';

export enum ConductAccountRole { PASSENGER = 'PASSENGER', DRIVER = 'DRIVER' }
registerEnumType(ConductAccountRole, { name: 'ConductAccountRole' });

@ObjectType()
export class ConductRule {
  @Field() active: boolean;
  @Field(() => Int) version: number;
  @Field() code: string;
  @Field(() => String) role: ConductAccountRole | 'BOTH';
  @Field() title: string;
  @Field(() => Int) points: number;
  @Field() guidance: string;
  @Field() topicLabel: string;
}

@ObjectType()
export class ConductTopic {
  @Field(() => ID) id: string;
  @Field() label: string;
  @Field(() => [ConductRule]) rules: ConductRule[];
}

@ObjectType()
export class ConductDecision {
  @Field(() => ID) id: string;
  @Field(() => ConductAccountRole) role: ConductAccountRole;
  @Field() title: string;
  @Field() code: string;
  @Field(() => String, { nullable: true }) topicLabel: string | null;
  @Field(() => Int) delta: number;
  @Field() reason: string;
  @Field(() => Date) createdAt: Date;
  @Field(() => Date, { nullable: true }) occurredAt: Date | null;
  @Field(() => ID, { nullable: true }) reverses: string | null;
  @Field(() => ID, { nullable: true }) reversedBy: string | null;
  @Field(() => ID) tripId: string;
  @Field(() => ID, { nullable: true }) bookingId: string | null;
}

@ObjectType()
export class ConductHistory {
  @Field(() => Int) balance: number;
  @Field(() => [ConductDecision]) items: ConductDecision[];
  @Field() hasMore: boolean;
}

@ObjectType()
export class ConductDeductionPreview {
  @Field(() => Int, { description: 'Mức trừ của quy tắc.' }) standardPoints: number;
  @Field(() => Int, { description: 'Số điểm thực trừ, không vượt điểm hiện có.' }) points: number;
  @Field(() => Int) balance: number;
  @Field(() => Int) balanceAfter: number;
  @Field(() => Date, { description: 'Lúc điểm được làm mới theo tháng (giờ Việt Nam).' }) resetsAt: Date;
}

@InputType()
export class SaveConductRuleInput {
  @Field() @Matches(/^[PDS][0-9]{2}$/) code: string;
  @Field() @Length(1, 64) topicId: string;
  @Field() @IsIn(['DRIVER','PASSENGER','BOTH']) role: string;
  @Field() @Length(1, 150) title: string;
  @Field() @Length(1, 2000) guidance: string;
  @Field(() => Int) @IsInt() @Min(1) @Max(4) points: number;
  @Field() @IsBoolean() active: boolean;
  @Field(() => Int) @IsInt() @Min(0) expectedVersion: number;
  @Field() @Length(1, 500) reason: string;
}

@InputType()
export class DeductConductInput {
  @Field(() => Int, { nullable: true }) @IsOptional() @Min(1) expectedVersion?: number;
  @Field(() => ID) @IsUUID() userId: string;
  @Field(() => ConductAccountRole) @IsEnum(ConductAccountRole) role: ConductAccountRole;
  @Field(() => ID) @IsUUID() tripId: string;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() bookingId?: string;
  @Field() @Length(3, 3) code: string;
  @Field() @Length(1, 1000) reason: string;
  @Field(() => Date, { nullable: true }) @IsOptional() occurredAt?: Date;
}
