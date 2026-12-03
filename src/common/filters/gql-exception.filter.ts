import { Catch, ArgumentsHost, Logger } from '@nestjs/common';
import { GqlExceptionFilter, GqlArgumentsHost } from '@nestjs/graphql';
import { GraphQLError } from 'graphql';

@Catch()
export class AppGqlExceptionFilter implements GqlExceptionFilter {
  private readonly logger = new Logger(AppGqlExceptionFilter.name);

  catch(exception: any, host: ArgumentsHost) {
    const gqlHost = GqlArgumentsHost.create(host);
    const info = gqlHost.getInfo();
    const fieldName = info?.fieldName || 'unknown_field';

    // Extract status code and message
    const status = exception?.status || exception?.getStatus?.() || 500;
    const message = exception?.message || 'Internal server error';

    // Structured logging of the internal error with stack trace
    this.logger.error(
      `GraphQL Exception on field "${fieldName}": ${message}`,
      exception?.stack,
    );

    // Business exceptions (4xx errors) are safe to expose
    if (status >= 400 && status < 500) {
      return new GraphQLError(message, {
        extensions: {
          code:
            status === 401
              ? 'UNAUTHENTICATED'
              : exception?.code || 'BAD_REQUEST',
          status,
          details: exception?.response?.message || null,
        },
      });
    }

    // Production security: Mask raw database and system errors
    const isDev = process.env.NODE_ENV === 'development';
    const clientMessage = isDev
      ? message
      : 'An unexpected internal error occurred. Please try again later.';

    return new GraphQLError(clientMessage, {
      extensions: {
        code: 'INTERNAL_SERVER_ERROR',
        status: 500,
      },
    });
  }
}
