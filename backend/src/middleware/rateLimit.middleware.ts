import { Request, Response, NextFunction } from "express";

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

/**
 * Creates a lightweight sliding-window rate limiter keyed by route + client IP
 * (+ optional account identifier so unrelated accounts/automated tests are not starved).
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyByBodyField?: string[];
  message?: string;
}) {
  const {
    windowMs,
    maxRequests,
    keyByBodyField = [],
    message = "Too many requests. Please wait before trying again.",
  } = options;

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    let accountPart = "";

    for (const field of keyByBodyField) {
      const val = req.body?.[field];
      if (typeof val === "string" && val.trim()) {
        accountPart = `:${val.trim().toLowerCase().slice(0, 64)}`;
        break;
      }
    }

    const key = `${req.baseUrl}${req.path}:${ip}${accountPart}`;
    const existing = buckets.get(key);

    if (!existing || now >= existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 5000) {
        for (const [k, b] of buckets.entries()) {
          if (now >= b.resetAt) buckets.delete(k);
        }
      }
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retrySec));
      res.status(429).json({
        success: false,
        message,
        retry_after_seconds: retrySec,
      });
      return;
    }

    next();
  };
}

export const authRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  keyByBodyField: ["email", "identifier", "name", "phone", "owner_id", "worker_id"],
  message: "Too many authentication attempts. Please try again in a minute.",
});

export const adminResetRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  message: "Too many password reset operations. Please wait briefly.",
});
