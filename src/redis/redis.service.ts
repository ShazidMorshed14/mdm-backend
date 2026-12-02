import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis, { RedisOptions } from "ioredis";
import { randomUUID } from "crypto";

export interface RedisLockOptions {
  /** Lock TTL in milliseconds (default: 10000) */
  ttl?: number;
  /** Max retries to acquire lock (default: 3) */
  retries?: number;
  /** Delay between retries in ms (default: 200) */
  retryDelay?: number;
}

export interface CacheOptions {
  /** Cache TTL in seconds */
  ttl?: number;
  forceRefresh?: boolean;
}

/**
 * Always use RedisService directly from the service layer (cache-aside,
 * locks, sessions, rate limiting). No cache decorators.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  public client: Redis;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit() {
    this.client = this.createClient();
    this.client.on("error", (err) =>
      this.logger.error(`Redis error: ${err.message}`),
    );
    this.client.on("reconnecting", () =>
      this.logger.warn("Redis reconnecting..."),
    );
    await this.client.connect();
    this.logger.log("Redis connected");
  }

  async onModuleDestroy() {
    await this.client?.quit();
    this.logger.log("Redis disconnected");
  }

  private createClient(): Redis {
    const url = this.config.get<string>("REDIS_URL");
    const useTls =
      this.config.get<string>("REDIS_TLS", "false") === "true" ||
      (url?.startsWith("rediss://") ?? false);

    const options: RedisOptions = {
      maxRetriesPerRequest: 1,
      retryStrategy: (times: number) =>
        times > 10 ? null : Math.min(times * 200, 5000),
      reconnectOnError: (err: Error) => err.message.includes("READONLY"),
      enableReadyCheck: true,
      lazyConnect: true,
      commandTimeout: Number(this.config.get("REDIS_COMMAND_TIMEOUT", 3000)),
      connectTimeout: Number(this.config.get("REDIS_CONNECT_TIMEOUT", 5000)),
      keepAlive: 30000,
      family: 4,
    };

    if (!url) {
      options.host = this.config.get<string>("REDIS_HOST", "localhost");
      options.port = Number(this.config.get("REDIS_PORT", 6379));
      options.username = this.config.get<string>("REDIS_USERNAME") || undefined;
      options.password = this.config.get<string>("REDIS_PASSWORD") || undefined;
      options.db = Number(this.config.get("REDIS_DB", 0));
    }
    if (useTls) options.tls = { rejectUnauthorized: true };

    return url ? new Redis(url, options) : new Redis(options);
  }

  // ─── Core operations ───────────────────────────────────

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds && ttlSeconds > 0) {
      await this.client.set(key, value, "EX", ttlSeconds);
    } else {
      await this.client.set(key, value);
    }
  }

  async del(...keys: string[]): Promise<number> {
    if (!keys.length) return 0;
    return this.client.del(...keys);
  }

  /** Read and delete atomically (one-time tokens / nonces). */
  async getDel(key: string): Promise<string | null> {
    return this.client.getdel(key);
  }

  async getJson<T = any>(key: string): Promise<T | null> {
    const raw = await this.client.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJson<T = any>(key: string, value: T, ttlSeconds?: number) {
    await this.set(key, JSON.stringify(value), ttlSeconds);
  }

  /** SCAN-based pattern delete (safe on large keyspaces). */
  async delPattern(pattern: string): Promise<number> {
    let cursor = "0";
    let deleted = 0;
    do {
      const [next, batch] = await this.client.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        200,
      );
      cursor = next;
      if (batch.length) deleted += await this.client.del(...batch);
    } while (cursor !== "0");
    return deleted;
  }

  // ─── Locks ─────────────────────────────────────────────

  /** Returns an unlock function, or null if the lock could not be acquired. */
  async acquireLock(
    resource: string,
    options?: RedisLockOptions,
  ): Promise<(() => Promise<void>) | null> {
    const { ttl = 10000, retries = 3, retryDelay = 200 } = options ?? {};
    const key = `lock:${resource}`;
    const token = randomUUID();

    for (let attempt = 0; attempt <= retries; attempt++) {
      const ok = await this.client.set(key, token, "PX", ttl, "NX");
      if (ok === "OK") {
        return async () => {
          // delete only if we still own it
          await this.client.eval(
            `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`,
            1,
            key,
            token,
          );
        };
      }
      if (attempt < retries) await this.sleep(retryDelay);
    }
    return null;
  }

  /** Run fn while holding a distributed lock. Throws if the lock is busy. */
  async withLock<T>(
    resource: string,
    fn: () => Promise<T>,
    options?: RedisLockOptions,
  ): Promise<T> {
    const unlock = await this.acquireLock(resource, options);
    if (!unlock) throw new Error(`Resource is busy: ${resource}`);
    try {
      return await fn();
    } finally {
      await unlock();
    }
  }

  // ─── Cache-aside ───────────────────────────────────────

  async cacheOrFetch<T>(
    key: string,
    fetchFn: () => Promise<T>,
    options?: CacheOptions,
  ): Promise<T> {
    const { ttl = 300, forceRefresh = false } = options ?? {};
    if (!forceRefresh) {
      try {
        const cached = await this.getJson<T>(key);
        if (cached !== null) return cached;
      } catch (err) {
        this.logger.warn(`Cache read failed for ${key}: ${(err as Error).message}`);
      }
    }
    const result = await fetchFn();
    if (result !== null && result !== undefined) {
      try {
        await this.setJson(key, result, ttl);
      } catch (err) {
        this.logger.warn(`Cache write failed for ${key}: ${(err as Error).message}`);
      }
    }
    return result;
  }

  // ─── Rate limiting (sliding window) ────────────────────

  async rateLimit(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<{ allowed: boolean; remaining: number; retryAfter?: number }> {
    const redisKey = `ratelimit:${key}`;
    const now = Date.now();
    const windowStart = now - windowSeconds * 1000;

    try {
      const pipeline = this.client.pipeline();
      pipeline.zremrangebyscore(redisKey, 0, windowStart);
      pipeline.zadd(redisKey, now.toString(), `${now}:${randomUUID()}`);
      pipeline.zcard(redisKey);
      pipeline.expire(redisKey, windowSeconds);
      const results = await pipeline.exec();
      const count = (results?.[2]?.[1] as number) ?? 0;

      if (count > limit) {
        const oldest = await this.client.zrange(redisKey, 0, 0, "WITHSCORES");
        const retryAfter =
          oldest.length >= 2
            ? Math.ceil((parseInt(oldest[1]) + windowSeconds * 1000 - now) / 1000)
            : windowSeconds;
        return { allowed: false, remaining: 0, retryAfter };
      }
      return { allowed: true, remaining: limit - count };
    } catch (err) {
      // Redis hiccup must not take the API down — fail open.
      this.logger.warn(`Rate limit check failed: ${(err as Error).message}`);
      return { allowed: true, remaining: limit };
    }
  }

  private sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
