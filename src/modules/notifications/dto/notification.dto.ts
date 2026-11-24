import { Field, ID, ObjectType } from '@nestjs/graphql';
@ObjectType()
export class InboxNotification {
    @Field(() => String, { nullable: true }) notificationType?: string;
    @Field(() => ID)
    id: string;
    @Field(() => ID, { nullable: true })
    bookingId: string | null;
    @Field(() => ID, { nullable: true })
    tripId: string | null;
    @Field(() => ID, {nullable:true}) recurringTemplateId: string | null;
    @Field(() => ID, {nullable:true}) recurringEnrollmentId: string | null;
    @Field()
    title: string;
    @Field(() => ID, { nullable: true }) recurringManagementId?: string | null;
    @Field(() => ID, { nullable: true }) supportCaseId?: string | null;
    @Field()
    body: string;
    @Field(() => Date)
    createdAt: Date;
    @Field(() => Date, { nullable: true })
    expiresAt?: Date | null;
    @Field(() => Date, { nullable: true })
    readAt: Date | null;
}
@ObjectType()
export class NotificationPage {
    @Field(() => [InboxNotification])
    items: InboxNotification[];
    @Field()
    hasNextPage: boolean;
    @Field(() => String, { nullable: true })
    endCursor: string | null;
}
