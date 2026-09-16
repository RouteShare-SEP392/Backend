import { ValidationPipe as NestValidationPipe } from '@nestjs/common';

export const createGlobalValidationPipe = () => {
  return new NestValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: {
      enableImplicitConversion: true,
    },
  });
};
