import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service';

@Controller('health')
export class ReadinessController {
  constructor(
    private readonly database: DataSource,
    private readonly redis: RedisService,
  ) {}

  @Get('ready')
  async ready(): Promise<{ status: 'ok' }> {
    try {
      await Promise.all([
        this.database.query('SELECT 1'),
        this.redis.ping(),
      ]);
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException('Dịch vụ chưa sẵn sàng');
    }
  }
}
