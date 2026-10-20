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
        // Im lặng khi Redis offline để không spam unhandled error ra terminal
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
   * Atomically verify an OTP and delete it if valid (prevents replay race conditions)
   */
  async verifyOtp(prefix: string, key: string, otp: string): Promise<boolean> {
    const fullKey = `otp:${prefix}:${key.trim().toLowerCase()}`;
    const cleanOtp = otp.trim();

    if (this.isConnected && this.client) {
      try {
        const luaScript = `
          if redis.call('get', KEYS[1]) == ARGV[1] then
            return redis.call('del', KEYS[1])
          else
            return 0
          end
        `;
        const result = await this.client.eval(luaScript, 1, fullKey, cleanOtp);
        return Number(result) === 1;
      } catch (err: any) {
        this.logger.warn(
          `Redis atomic verifyOtp failed (${err.message}), falling back to in-memory`,
        );
      }
    }

    this.cleanExpiredInMemory();
    const entry = this.inMemoryStore.get(fullKey);
    if (!entry || entry.expiresAt <= Date.now()) {
      return false;
    }

    if (entry.value.trim() === cleanOtp) {
      this.inMemoryStore.delete(fullKey);
      return true;
    }
    return false;
  }

  /**
   * Track failed OTP attempts. If maxAttempts exceeded, invalidates the OTP and returns { allowed: false }.
   */
  async recordFailedOtpAttempt(
    prefix: string,
    key: string,
    maxAttempts = 5,
    ttlSeconds = 300,
  ): Promise<{ allowed: boolean; remaining: number }> {
    const attemptsKey = `otp_attempts:${prefix}:${key.trim().toLowerCase()}`;

    let current = 1;
    if (this.isConnected && this.client) {
      try {
        current = await this.client.incr(attemptsKey);
        if (current === 1) {
          await this.client.expire(attemptsKey, ttlSeconds);
        }
      } catch (err: any) {
        this.logger.warn(`Redis incr failed for attempts (${err.message}), using in-memory`);
        current = this.incrementInMemory(attemptsKey, ttlSeconds);
      }
    } else {
      current = this.incrementInMemory(attemptsKey, ttlSeconds);
    }

    if (current >= maxAttempts) {
      await this.deleteOtp(prefix, key);
      await this.deleteKey(attemptsKey);
      return { allowed: false, remaining: 0 };
    }

    return { allowed: true, remaining: maxAttempts - current };
  }

  /**
   * Reset failed OTP attempts counter on successful verification
   */
  async resetFailedOtpAttempts(prefix: string, key: string): Promise<void> {
    const attemptsKey = `otp_attempts:${prefix}:${key.trim().toLowerCase()}`;
    await this.deleteKey(attemptsKey);
  }

  private async deleteKey(key: string): Promise<void> {
    if (this.isConnected && this.client) {
      try {
        await this.client.del(key);
        return;
      } catch (err) {
        // fallback
      }
    }
    this.inMemoryStore.delete(key);
  }

  private incrementInMemory(key: string, ttlSeconds: number): number {
    this.cleanExpiredInMemory();
    const entry = this.inMemoryStore.get(key);
    const now = Date.now();
    let val = 1;
    if (entry && entry.expiresAt > now) {
      val = parseInt(entry.value, 10) + 1;
    }
    this.inMemoryStore.set(key, {
      value: val.toString(),
      expiresAt: now + ttlSeconds * 1000,
    });
    return val;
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
  async checkCooldown(
    key: string,
    cooldownSeconds = 60,
  ): Promise<{ allowed: boolean; waitSeconds: number }> {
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
        this.logger.warn(
          `Redis checkDailyRateLimit failed (${err.message}), fallback to in-memory`,
        );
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
   * Generic JSON get with TTL support and in-memory fallback
   */
  async getJson<T>(key: string): Promise<T | null> {
    if (this.isConnected && this.client) {
      try {
        const raw = await this.client.get(key);
        if (raw) {
          return JSON.parse(raw) as T;
        }
        return null;
      } catch (err: any) {
        this.logger.warn(
          `Redis getJson failed for ${key} (${err.message}), reading from in-memory`,
        );
      }
    }

    this.cleanExpiredInMemory();
    const entry = this.inMemoryStore.get(key);
    if (entry && entry.expiresAt > Date.now()) {
      try {
        return JSON.parse(entry.value) as T;
      } catch {
        return null;
      }
    }
    return null;
  }

  /**
   * Generic JSON set with TTL support and in-memory fallback
   */
  async setJson<T>(key: string, data: T, ttlSeconds: number): Promise<void> {
    const raw = JSON.stringify(data);
    if (this.isConnected && this.client) {
      try {
        await this.client.set(key, raw, 'EX', ttlSeconds);
        return;
      } catch (err: any) {
        this.logger.warn(`Redis setJson failed for ${key} (${err.message}), using in-memory store`);
      }
    }

    this.cleanExpiredInMemory();
    this.inMemoryStore.set(key, {
      value: raw,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }
  /** Tuyến draft là dữ liệu authoritative: không dùng fallback bộ nhớ riêng từng process trong production. */
  async getJsonStrict<T>(key: string): Promise<T | null> {
    if (this.isConnected && this.client) {
      const raw = await this.client.get(key);
      return raw === null ? null : (JSON.parse(raw) as T);
    }

    // In development mode without Redis running, fallback to in-memory store
    const isDev =
      this.configService.get<string>('NODE_ENV') !== 'production' && !process.env.JEST_WORKER_ID;
    if (isDev) {
      this.cleanExpiredInMemory();
      const entry = this.inMemoryStore.get(key);
      if (entry && entry.expiresAt > Date.now()) {
        try {
          return JSON.parse(entry.value) as T;
        } catch {
          return null;
        }
      }
      return null;
    }

    throw new Error('Redis unavailable');
  }

  async setJsonStrict<T>(key: string, data: T, ttlSeconds: number): Promise<void> {
    if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
      throw new Error('Redis unavailable: invalid TTL');
    }

    if (this.isConnected && this.client) {
      await this.client.set(key, JSON.stringify(data), 'EX', ttlSeconds);
      return;
    }

    // In development mode without Redis running, fallback to in-memory store
    const isDev =
      this.configService.get<string>('NODE_ENV') !== 'production' && !process.env.JEST_WORKER_ID;
    if (isDev) {
      this.logger.warn(
        `Redis unavailable for setJsonStrict(${key}). Using in-memory fallback in dev mode.`,
      );
      this.cleanExpiredInMemory();
      this.inMemoryStore.set(key, {
        value: JSON.stringify(data),
        expiresAt: Date.now() + ttlSeconds * 1000,
      });
      return;
    }

    throw new Error('Redis unavailable');
  }
}
