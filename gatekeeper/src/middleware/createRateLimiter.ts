import type { RequestHandler } from "express";

import { config } from "../config";
import { InMemoryRateLimiter, type RateLimiterOptions } from "./rateLimiter";
import { RedisRateLimiter } from "./redisRateLimiter";

export interface RateLimiter {
  middleware(): RequestHandler;
  close?(): Promise<void>;
}

/**
 * Production: set REDIS_URL for distributed rate limiting across gatekeeper instances.
 * Development: in-memory store (single process).
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  if (config.redisUrl) {
    console.log("[gatekeeper] Rate limiter: Redis (%s)", config.redisUrl.replace(/:[^:@]+@/, ":***@"));
    return new RedisRateLimiter(config.redisUrl, options);
  }
  console.log("[gatekeeper] Rate limiter: in-memory (set REDIS_URL for production)");
  return new InMemoryRateLimiter(options);
}
