import "dotenv/config";

export const config = {
  port: parseInt(process.env.PORT ?? "8787", 10),
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS ?? "60000", 10),
  rateLimitMaxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS ?? "30", 10),
  tempAccessKeyTtlSeconds: parseInt(process.env.TEMP_ACCESS_KEY_TTL_SECONDS ?? "900", 10),
  redisUrl: process.env.REDIS_URL,
  ingestApiUrl: process.env.INGEST_API_URL,
} as const;
