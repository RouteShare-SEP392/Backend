import { environmentValidationSchema } from './env.validation';

describe('Environment Validation Schema', () => {
  const validConfig = {
    NODE_ENV: 'development',
    PORT: 3000,
    DB_HOST: 'localhost',
    DB_PORT: 5432,
    DB_USERNAME: 'postgres',
    DB_PASSWORD: 'password',
    DB_DATABASE: 'routeshare',
    DB_SSL: false,
    DB_SYNCHRONIZE: false,
    JWT_SECRET: 'this_is_a_very_long_and_secure_jwt_secret_key_12345',
    JWT_EXPIRES_IN: '7d',
  };

  it('should validate a complete valid configuration', () => {
    const { error, value } = environmentValidationSchema.validate(validConfig);
    expect(error).toBeUndefined();
    expect(value.DB_HOST).toBe('localhost');
  });

  it('should fail if DB_HOST is missing', () => {
    const invalidConfig = { ...validConfig };
    delete invalidConfig.DB_HOST;

    const { error } = environmentValidationSchema.validate(invalidConfig);
    expect(error).toBeDefined();
    expect(error?.message).toContain('"DB_HOST" is required');
  });

  it('should fail if JWT_SECRET is less than 16 characters', () => {
    const invalidConfig = { ...validConfig, JWT_SECRET: 'short' };

    const { error } = environmentValidationSchema.validate(invalidConfig);
    expect(error).toBeDefined();
    expect(error?.message).toContain('"JWT_SECRET" length must be at least 16 characters long');
  });

  it('rejects schema synchronization so migrations remain authoritative', () => {
    const {error} = environmentValidationSchema.validate({...validConfig, DB_SYNCHRONIZE: true});
    expect(error).toBeDefined();
  });
});
