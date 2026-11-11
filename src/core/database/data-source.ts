import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import { join } from 'node:path';

dotenv.config();

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  entities: [join(__dirname, '../../**/*.entity.{ts,js}').replace(/\\/g, '/')],
  migrations: [join(__dirname, 'migrations/*.{ts,js}').replace(/\\/g, '/')],
  ssl: process.env.DB_SSL === 'true'
    ? { rejectUnauthorized: process.env.DB_SSL_VERIFY === 'true' || process.env.NODE_ENV === 'production' }
    : false,
  uuidExtension: 'pgcrypto',
  synchronize: false,
});
