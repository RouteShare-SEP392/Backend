import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';
import { readMessagingConfig } from './core/messaging/services/messaging-config.service';
async function bootstrap() {
    readMessagingConfig({ ...process.env, APP_ROLE: 'worker' });
    const app = await NestFactory.createApplicationContext(WorkerModule);
    app.enableShutdownHooks();
}
bootstrap().catch(() => { console.error('Không thể khởi động worker.'); process.exitCode = 1; });
