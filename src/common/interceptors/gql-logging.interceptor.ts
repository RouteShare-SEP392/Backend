import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

@Injectable()
export class GqlLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('GraphQL');

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const gqlCtx = GqlExecutionContext.create(context);
    const info = gqlCtx.getInfo();

    // Skip non-GraphQL requests or introspection queries
    if (!info) {
      return next.handle();
    }

    const fieldName = info.fieldName;
    if (fieldName === '__schema' || fieldName === '__type') {
      return next.handle();
    }

    const opType = (info.operation?.operationType || 'query').toUpperCase();
    const opName = info.operation?.name?.value
      ? `${info.operation.name.value} (${fieldName})`
      : fieldName;

    const req = gqlCtx.getContext()?.req;
    const user = req?.user;
    const userInfo = user
      ? `${user.fullName || user.id.slice(0, 8)} (${user.role})`
      : 'Anonymous';

    const now = Date.now();

    return next.handle().pipe(
      tap({
        next: () => {
          const latency = Date.now() - now;
          this.logger.log(
            `[${opType}] ${opName} | User: ${userInfo} | +${latency}ms | SUCCESS`,
          );
        },
        error: (err) => {
          const latency = Date.now() - now;
          this.logger.warn(
            `[${opType}] ${opName} | User: ${userInfo} | +${latency}ms | FAILED: ${err?.message || 'Error'}`,
          );
        },
      }),
    );
  }
}
