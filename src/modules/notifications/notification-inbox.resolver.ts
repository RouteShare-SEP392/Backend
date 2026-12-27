import { Args, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AllowLockedAccount } from '../../common/decorators/allow-locked-account.decorator';
import { NotificationInbox } from './services/notification-inbox.service';
import { InboxNotification, NotificationPage } from './dto/notification.dto';
@AllowLockedAccount()
@Resolver()
@UseGuards(GqlJwtGuard)
export class NotificationInboxResolver {
    constructor(private readonly inbox: NotificationInbox) { }
    @Query(() => NotificationPage, { description: 'Danh sách thông báo của bạn' })
    myNotifications(
    @CurrentUser('id')
    userId: string,
    @Args('first', { type: () => Int, defaultValue: 20 })
    first: number,
    @Args('after', { type: () => String, nullable: true })
    after?: string) { return this.inbox.list(userId, first, after); }
    @Mutation(() => InboxNotification, { description: 'Đánh dấu thông báo đã đọc' })
    markNotificationRead(
    @CurrentUser('id')
    userId: string,
    @Args('id', { type: () => ID })
    id: string) { return this.inbox.markRead(userId, id); }
}
