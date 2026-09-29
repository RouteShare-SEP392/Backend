import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';

export const CurrentUser = createParamDecorator(
  (data: string | undefined, context: ExecutionContext) => {
    const ctx = GqlExecutionContext.create(context);
    const req = ctx.getContext().req;
    const user = req?.user;
    if (!user) {
      return null;
    }

    // Attach userId alias if id is present for compatibility across modules
    if (user.id && !user.userId) {
      user.userId = user.id;
    }

    if (data) {
      if (data === 'id' || data === 'userId') {
        return user.id || user.userId;
      }
      return user[data];
    }

    return user;
  },
);
