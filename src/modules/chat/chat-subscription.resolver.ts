import { ForbiddenException } from '@nestjs/common';
import { Args, Context, ID, Resolver, Subscription } from '@nestjs/graphql';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import { ChatHistoryService } from './services/chat-history.service';
import { ChatUpdatesService } from './services/chat-updates.service';

@Resolver()
export class ChatSubscriptionResolver {
  constructor(
    private readonly jwt: JwtService,
    private readonly history: ChatHistoryService,
    private readonly updates: ChatUpdatesService,
  ) {}

  @Subscription(() => Boolean, { resolve: (value: boolean) => value })
  async bookingChatChanged(
    @Args('bookingId', { type: () => ID }) bookingId: string,
    @Context('chatToken') token?: string,
  ): Promise<AsyncGenerator<boolean>> {
    return this.subscribe(bookingId, token, false);
  }

  @Subscription(() => Boolean, { resolve: (value: boolean) => value })
  enrollmentChatChanged(
    @Args('enrollmentId', { type: () => ID }) enrollmentId: string,
    @Context('chatToken') token?: string,
  ): Promise<AsyncGenerator<boolean>> {
    return this.subscribe(enrollmentId, token, true);
  }

  private async subscribe(bookingId: string, token: string | undefined, enrollment: boolean): Promise<AsyncGenerator<boolean>> {
    const payload = token
      ? await this.jwt.verifyAsync<{ sub: string; exp: number }>(token).catch(() => null)
      : null;
    if (!payload || !isUUID(payload.sub) || !Number.isFinite(payload.exp)) {
      throw new ForbiddenException('Phiên đăng nhập không hợp lệ.');
    }
    const checkAccess = () => enrollment ? this.history.listEnrollment(payload.sub, bookingId, 1) : this.history.list(payload.sub, bookingId, 1);
    await checkAccess();
    const controller = new AbortController();
    const stream = this.stream(bookingId, payload.exp * 1000, controller, checkAccess);
    const close = stream.return.bind(stream);
    stream.return = (value) => {
      controller.abort();
      return close(value);
    };
    return stream;
  }

  private async *stream(bookingId: string, expiry: number, controller: AbortController, checkAccess: () => Promise<unknown>): AsyncGenerator<boolean> {
    const timeout = setTimeout(() => controller.abort(), Math.max(0, expiry - Date.now()));
    const signals = this.updates.listen(bookingId, controller.signal);
    try {
      // Refresh after subscribing to cover changes between the initial query and WebSocket setup.
      yield true;
      for await (const _ of signals) {
        if (Date.now() >= expiry) return;
        await checkAccess();
        yield true;
      }
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      clearTimeout(timeout);
      controller.abort();
    }
  }
}
