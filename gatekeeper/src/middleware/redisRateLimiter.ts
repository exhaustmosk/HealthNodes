import type { Request, Response, NextFunction } from "express";
import Redis from "ioredis";

import { sendRateLimited } from "../utils/secureErrors";
import type { RateLimiterOptions } from "./rateLimiter";

/**
 * Redis-backed fixed-window rate limiter for production multi-instance deployments.
 * Falls back gracefully if Redis is unreachable (allows request — log in production).
 */
export class RedisRateLimiter {
  private redis: Redis;
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly keyPrefix: string;

  constructor(redisUrl: string, options: RateLimiterOptions, keyPrefix = "gk:rl:") {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
    });
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.keyPrefix = keyPrefix;
  }

  private key(req: Request): string {
    const ip =
      (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ??
      req.socket.remoteAddress ??
      "unknown";
    const requester = (req.headers["x-requester-id"] as string | undefined) ?? "anonymous";
    return `${this.keyPrefix}${ip}:${requester}`;
  }

  middleware() {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const k = this.key(req);
      const windowSec = Math.max(1, Math.ceil(this.windowMs / 1000));

      try {
        if (this.redis.status !== "ready") {
          await this.redis.connect();
        }

        const count = await this.redis.incr(k);
        if (count === 1) {
          await this.redis.expire(k, windowSec);
        }

        if (count > this.maxRequests) {
          res.setHeader("Retry-After", String(windowSec));
          sendRateLimited(res);
          return;
        }

        next();
      } catch (err) {
        console.warn("[gatekeeper] Redis rate limiter unavailable — allowing request:", err);
        next();
      }
    };
  }

  async close(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }
}
