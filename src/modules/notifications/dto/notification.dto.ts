import { Field, ID, ObjectType } from '@nestjs/graphql';
@ObjectType()
export class InboxNotification {
    @Field(() => ID)
    id: string;
    @Field(() => ID)
    bookingId: string;
    @Field()
    title: string;
    @Field()
    body: string;
    @Field(() => Date)
    createdAt: Date;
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
