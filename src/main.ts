import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { createGlobalValidationPipe } from './common/pipes/validation.pipe';
import { AppGqlExceptionFilter } from './common/filters/gql-exception.filter';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  const configService = app.get(ConfigService);
  const port = configService.get<number>('PORT', 3000);
  const nodeEnv = configService.get<string>('NODE_ENV', 'development');

  // Global validation with strict property whitelisting
  app.useGlobalPipes(createGlobalValidationPipe());

  // Global error masking filter for GraphQL
  app.useGlobalFilters(new AppGqlExceptionFilter());

  // Enable CORS
  app.enableCors({
    origin: true,
    credentials: true,
  });

  await app.listen(port);
  logger.log(`🚀 RouteShare Backend is running in [${nodeEnv}] mode on: http://localhost:${port}`);
  logger.log(`📊 GraphQL Playground/Explorer available at: http://localhost:${port}/graphql`);
}

bootstrap();
