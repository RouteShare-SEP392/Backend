import * as Joi from 'joi';

export const environmentValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test', 'staging')
    .default('development'),
  PORT: Joi.number().default(3000),

  // Azure PostgreSQL Flexible Server
  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_DATABASE: Joi.string().required(),
  DB_SSL: Joi.boolean().default(false),
  DB_SSL_VERIFY: Joi.boolean().default(false),
  DB_SYNCHRONIZE: Joi.boolean().valid(false).default(false),

  // JWT Security
  JWT_SECRET: Joi.string().min(16).required(),
  JWT_EXPIRES_IN: Joi.string().default('7d'),
  ASSISTANT_ENABLED: Joi.boolean().default(false),
  ASSISTANT_CHAT_ENABLED: Joi.boolean().default(false),
  ASSISTANT_INTERPRETER_URL: Joi.when('ASSISTANT_CHAT_ENABLED', {
    is: true, then: Joi.string().uri({ scheme: ['http', 'https'] }).required(),
    otherwise: Joi.string().uri({ scheme: ['http', 'https'] }).optional(),
  }),
  ASSISTANT_INTERNAL_SECRET: Joi.when('ASSISTANT_CHAT_ENABLED', {
    is: true, then: Joi.string().min(32).required(),
    otherwise: Joi.string().min(32).optional(),
  }),
  ASSISTANT_PRICING_USD_PER_MILLION: Joi.string().max(10000).default('{}'),
  VILAO_API_KEY: Joi.string().trim().pattern(/^sk-\S+$/).allow('').optional(),
  ASSISTANT_PRIVATE_KEY: Joi.when('ASSISTANT_ENABLED', {
    is: true,
    then: Joi.string().trim().required(),
    otherwise: Joi.string().optional(),
  }),
});
