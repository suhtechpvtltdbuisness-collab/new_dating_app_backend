import type { NextFunction, Request, Response } from "express";
import { AuthError } from "../errors/AuthError";

/**
 * Fixed-window limiter kept in memory (per server instance), keyed by the signed-in
 * user, or the IP address when there is none.
 */
export function rateLimit(maxPerWindow: () => number, windowMs = 60_000) {
  const windows = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (windows.size > 10_000) {
      for (const [key, entry] of windows) if (entry.resetAt <= now) windows.delete(key);
    }

    const key = String(res.locals.user?.sub ?? req.ip);
    let entry = windows.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      windows.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > maxPerWindow()) {
      res.setHeader("Retry-After", Math.ceil((entry.resetAt - now) / 1000));
      next(new AuthError("Too many requests. Please slow down", 429));
      return;
    }
    next();
  };
}
