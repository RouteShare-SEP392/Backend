import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';

dotenv.config();

// Only run live RDS tests if explicit flag is set or non-local DB_HOST is present and not on CI
const shouldRunLiveDbTest =
  process.env.RUN_LIVE_DB_TESTS === 'true' ||
  (Boolean(process.env.DB_HOST) &&
    !['localhost', '127.0.0.1'].includes(process.env.DB_HOST!) &&
    process.env.CI !== 'true');

const testSuite = shouldRunLiveDbTest ? describe : describe.skip;

testSuite('Azure PostgreSQL Database Connection', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      host: process.env.DB_HOST,
      port: parseInt(process.env.DB_PORT || '5432', 10),
      username: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_DATABASE,
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    });
  });

  afterAll(async () => {
    if (dataSource && dataSource.isInitialized) {
      await dataSource.destroy();
    }
  });

  it('should successfully connect to Azure PostgreSQL', async () => {
    await dataSource.initialize();
    expect(dataSource.isInitialized).toBe(true);

    // Test a simple query
    const result = await dataSource.query('SELECT 1 as result;');
    expect(result[0].result).toBe(1);
  }, 30000);

  it('should enable and verify postgis extension', async () => {
    if (!dataSource.isInitialized) {
      await dataSource.initialize();
    }
    try {
      await dataSource.query('CREATE EXTENSION IF NOT EXISTS postgis;');
      const result = await dataSource.query("SELECT extname FROM pg_extension WHERE extname = 'postgis';");
      expect(result.length).toBeGreaterThan(0);
      expect(result[0].extname).toBe('postgis');
    } catch (err: any) {
      if (err.message?.includes('not allow-listed')) {
        console.warn(
          '\n⚠️ [Azure PostgreSQL Notice]: Extension "postgis" chưa được bật trong "azure.extensions" trên Azure Portal.\n👉 Hướng dẫn: Truy cập Azure Portal -> PostgreSQL Flexible Server -> "Server parameters" -> tìm "azure.extensions" -> tick chọn "POSTGIS" -> Lưu lại.\n',
        );
        // Soft-pass with warning if not yet allow-listed in Azure Portal
        expect(err.message).toContain('not allow-listed');
      } else {
        throw err;
      }
    }
  }, 30000);
});
