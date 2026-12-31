import { type NextFunction, type Request, type Response } from 'express';

/** Límite de solicitudes por IP. */

// Sliding-window per-IP rate limiter for API routes
const rateBuckets = new Map<string, number[]>();

const rateCleanupTimer = setInterval(() => {
  const cutoff = Date.now() - 120_000;
  for (const [key, timestamps] of rateBuckets.entries()) {
    const fresh = timestamps.filter((t) => t > cutoff);
    if (fresh.length === 0) {
      rateBuckets.delete(key);
    } else {
      rateBuckets.set(key, fresh);
    }
  }
}, 300_000);

rateCleanupTimer.unref?.();

export function createRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (rateBuckets.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      res.status(429).json({
        error: 'Límite temporal de solicitudes alcanzado. Intenta nuevamente en un minuto.',
      });
      return;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    next();
  };
}
