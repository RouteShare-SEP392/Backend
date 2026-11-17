import { Module } from '@nestjs/common';
import { GraphQLModule as NestGraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { join } from 'path';
import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';

@Module({
  imports: [
    NestGraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const isDev = configService.get<string>('NODE_ENV') === 'development';
        return {
          autoSchemaFile:
            process.env.NODE_ENV === 'production'
              ? true
              : join(process.cwd(), 'src/schema.gql'),
          sortSchema: true,
          playground: false,
          plugins: isDev
            ? [
                ApolloServerPluginLandingPageLocalDefault({
                  embed: true,
                  includeCookies: true,
                }) as any,
              ]
            : [],
          introspection: true,
          context: ({ req, res }) => ({ req, res }),
          subscriptions: {
            'graphql-ws': {
              connectionInitWaitTimeout: 5000,
              context: ({ connectionParams }) => {
                const authorization = connectionParams?.authorization;
                return {
                  chatToken: typeof authorization === 'string' && authorization.startsWith('Bearer ')
                    ? authorization.slice(7)
                    : undefined,
                };
              },
            },
          },
          formatError: (error) => {
            // Production Error Masking: Hide internal database and runtime details
            if (!isDev && error.extensions?.code === 'INTERNAL_SERVER_ERROR') {
              return {
                message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
                extensions: {
                  code: 'INTERNAL_SERVER_ERROR',
                },
              };
            }
            return error;
          },
        };
      },
    }),
  ],
})
export class AppGraphQLModule {}
