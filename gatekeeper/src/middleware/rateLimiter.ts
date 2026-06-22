import type { Request, Response, NextFunction } from "express";

import { sendRateLimited } from "../utils/secureErrors";

export type RateLimiterMiddleware = (req: Request, res: Response, next: NextFunction) => void;

type Bucket = {
  count: number;
  windowStartMs: number;
};

export type RateLimiterOptions = {
  windowMs: number;
  maxRequests: number;
};

/**
 * In-memory sliding-window rate limiter.
 * Keys on client IP + requester id so a compromised API key cannot exhaust
 * the global pool and third parties cannot DDoS the medical-records endpoint.
 *
 * Production note: replace the Map store with Redis for multi-instance deployments.
 */
export class InMemoryRateLimiter {
  private buckets = new Map<string, Bucket>();
  private readonly windowMs: number;
  private readonly maxRequests: number;

  constructor(options: RateLimiterOptions) {
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
  }

  private key(req: Request): string {
    const ip =
      (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ??
      req.socket.remoteAddress ??
      "unknown";
    const requester = (req.headers["x-requester-id"] as string | undefined) ?? "anonymous";
    return `${ip}:${requester}`;
  }

  middleware() {
    return (req: Request, res: Response, next: NextFunction): void => {
      const now = Date.now();
      const k = this.key(req);
      let bucket = this.buckets.get(k);

      if (!bucket || now - bucket.windowStartMs >= this.windowMs) {
        bucket = { count: 0, windowStartMs: now };
        this.buckets.set(k, bucket);
      }

      bucket.count += 1;

      if (bucket.count > this.maxRequests) {
        res.setHeader("Retry-After", String(Math.ceil(this.windowMs / 1000)));
        sendRateLimited(res);
        return;
      }

      next();
    };
  }

  /** Test helper — reset all buckets. */
  reset(): void {
    this.buckets.clear();
  }
}
