import type { Response } from "express";

/** Generic denial — never leak whether headers, keys, or signatures failed. */
export const DENY_UNAUTHORIZED = "Access denied. Valid patient authorization is required.";
export const DENY_FORBIDDEN = "Access denied. Insufficient authorization for this resource.";
export const DENY_RATE_LIMIT = "Too many requests. Please retry later.";

export function sendUnauthorized(res: Response, message = DENY_UNAUTHORIZED): void {
  res.status(401).json({ error: message });
}

export function sendForbidden(res: Response, message = DENY_FORBIDDEN): void {
  res.status(403).json({ error: message });
}

export function sendRateLimited(res: Response): void {
  res.status(429).json({ error: DENY_RATE_LIMIT });
}

export function sendBadRequest(res: Response): void {
  // Intentionally vague — do not enumerate missing fields to attackers.
  res.status(400).json({ error: "Invalid request." });
}
