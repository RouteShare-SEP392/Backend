import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private isConnected = false;

  // In-memory fallback map if Redis is not running
  private inMemoryStore = new Map<string, { value: string; expiresAt: number }>();

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    const host = this.configService.get<string>('REDIS_HOST', 'localhost');
    const port = Number(this.configService.get<number>('REDIS_PORT', 6379));

    try {
      this.client = new Redis({
        host,
        port,
        maxRetriesPerRequest: 1,
        retryStrategy: (times) => {
          if (times > 3) {
            this.logger.warn(`Redis connection failed after 3 retries. Using in-memory store.`);
            return null; // Stop retrying
          }
          return Math.min(times * 200, 1000);
        },
        lazyConnect: true,
      });

      this.client
        .connect()
        .then(() => {
          this.isConnected = true;
          this.logger.log(`✅ Connected to Redis at ${host}:${port}`);
        })
        .catch((err) => {
          this.isConnected = false;
          this.logger.warn(
            `⚠️ Could not connect to Redis at ${host}:${port} (${err.message}). Falling back to in-memory store.`,
          );
        });

      this.client.on('error', (err) => {
        if (this.isConnected) {
          this.logger.warn(`Redis connection issue: ${err.message}`);
        }
        this.isConnected = false;
      });

      this.client.on('close', () => {
        this.isConnected = false;
      });
    } catch (err: any) {
      this.isConnected = false;
      this.logger.warn(`Redis init error: ${err.message}. Using in-memory fallback.`);
    }
  }

  onModuleDestroy() {
    if (this.client) {
      this.client.disconnect();
    }
  }

  private cleanExpiredInMemory() {
    const now = Date.now();
    for (const [k, v] of this.inMemoryStore.entries()) {
      if (v.expiresAt <= now) {
        this.inMemoryStore.delete(k);
      }
    }
  }

  /**
   * Store an OTP with a specified TTL (default: 300 seconds / 5 minutes)
   */
  async setOtp(prefix: string, key: string, otp: string, ttlSeconds = 300): Promise<void> {
    const fullKey = `otp:${prefix}:${key.trim().toLowerCase()}`;
    if (this.isConnected && this.client) {
      try {
        await this.client.set(fullKey, otp, 'EX', ttlSeconds);
        return;
      } catch (err: any) {
        this.logger.warn(`Redis setOtp failed (${err.message}), using in-memory store`);
      }
    }

    this.cleanExpiredInMemory();
    this.inMemoryStore.set(fullKey, {
      value: otp,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  /**
   * Retrieve an OTP
   */
  async getOtp(prefix: string, key: string): Promise<string | null> {
    const fullKey = `otp:${prefix}:${key.trim().toLowerCase()}`;
    if (this.isConnected && this.client) {
      try {
        return await this.client.get(fullKey);
      } catch (err: any) {
        this.logger.warn(`Redis getOtp failed (${err.message}), reading from in-memory`);
      }
    }

    this.cleanExpiredInMemory();
    const entry = this.inMemoryStore.get(fullKey);
    if (entry && entry.expiresAt > Date.now()) {
      return entry.value;
    }
    return null;
  }

  /**
   * Verify an OTP and delete it if valid
   */
  async verifyOtp(prefix: string, key: string, otp: string): Promise<boolean> {
    const storedOtp = await this.getOtp(prefix, key);
    if (!storedOtp) {
      return false;
    }

    const isValid = storedOtp.trim() === otp.trim();
    if (isValid) {
      await this.deleteOtp(prefix, key);
    }
    return isValid;
  }

  /**
   * Delete an OTP
   */
  async deleteOtp(prefix: string, key: string): Promise<void> {
    const fullKey = `otp:${prefix}:${key.trim().toLowerCase()}`;
    if (this.isConnected && this.client) {
      try {
        await this.client.del(fullKey);
        return;
      } catch (err) {
        // fallback
      }
    }
    this.inMemoryStore.delete(fullKey);
  }

  /**
   * Check cooldown between consecutive OTP send requests (default: 60s cooldown)
   */
  async checkCooldown(key: string, cooldownSeconds = 60): Promise<{ allowed: boolean; waitSeconds: number }> {
    const cooldownKey = `cooldown:${key.trim().toLowerCase()}`;
    if (this.isConnected && this.client) {
      try {
        const ttl = await this.client.ttl(cooldownKey);
        if (ttl > 0) {
          return { allowed: false, waitSeconds: ttl };
        }
        await this.client.set(cooldownKey, '1', 'EX', cooldownSeconds);
        return { allowed: true, waitSeconds: 0 };
      } catch (err) {
        // fallback
      }
    }

    const entry = this.inMemoryStore.get(cooldownKey);
    const now = Date.now();
    if (entry && entry.expiresAt > now) {
      const waitSeconds = Math.ceil((entry.expiresAt - now) / 1000);
      return { allowed: false, waitSeconds };
    }
    this.inMemoryStore.set(cooldownKey, {
      value: '1',
      expiresAt: now + cooldownSeconds * 1000,
    });
    return { allowed: true, waitSeconds: 0 };
  }

  /**
   * Rate limiting: max requests within a sliding window
   */
  async checkRateLimit(
    key: string,
    maxAttempts = 5,
    windowSeconds = 600,
  ): Promise<{ allowed: boolean; remaining: number }> {
    const rateLimitKey = `ratelimit:${key.trim().toLowerCase()}`;
    if (this.isConnected && this.client) {
      try {
        const current = await this.client.incr(rateLimitKey);
        if (current === 1) {
          await this.client.expire(rateLimitKey, windowSeconds);
        }
        if (current > maxAttempts) {
          return { allowed: false, remaining: 0 };
        }
        return { allowed: true, remaining: maxAttempts - current };
      } catch (err) {
        // fallback
      }
    }

    const entry = this.inMemoryStore.get(rateLimitKey);
    const now = Date.now();
    let current = 1;
    if (entry && entry.expiresAt > now) {
      current = parseInt(entry.value, 10) + 1;
    }
    this.inMemoryStore.set(rateLimitKey, {
      value: current.toString(),
      expiresAt: now + windowSeconds * 1000,
    });

    if (current > maxAttempts) {
      return { allowed: false, remaining: 0 };
    }
    return { allowed: true, remaining: maxAttempts - current };
  }

  /**
   * Daily rate limiting for OTP: max 5 requests per 24 hours (86400s)
   */
  async checkDailyRateLimit(
    key: string,
    maxAttempts = 5,
    windowSeconds = 86400,
  ): Promise<{ allowed: boolean; remaining: number }> {
    const rateLimitKey = `daily_otp_count:${key.trim().toLowerCase()}`;
    if (this.isConnected && this.client) {
      try {
        const current = await this.client.incr(rateLimitKey);
        if (current === 1) {
          await this.client.expire(rateLimitKey, windowSeconds);
        }
        if (current > maxAttempts) {
          return { allowed: false, remaining: 0 };
        }
        return { allowed: true, remaining: maxAttempts - current };
      } catch (err: any) {
        this.logger.warn(`Redis checkDailyRateLimit failed (${err.message}), fallback to in-memory`);
      }
    }

    const entry = this.inMemoryStore.get(rateLimitKey);
    const now = Date.now();
    let current = 1;
    if (entry && entry.expiresAt > now) {
      current = parseInt(entry.value, 10) + 1;
    }
    this.inMemoryStore.set(rateLimitKey, {
      value: current.toString(),
      expiresAt: now + windowSeconds * 1000,
    });

    if (current > maxAttempts) {
      return { allowed: false, remaining: 0 };
    }
    return { allowed: true, remaining: maxAttempts - current };
  }
}
