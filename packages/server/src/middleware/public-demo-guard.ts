import type { Request, Response, NextFunction } from 'express';

export interface SlidingWindowOptions {
  windowMs: number;
  max: number;
  message: string;
  code?: string;
}

export function createSlidingWindowLimiter(opts: SlidingWindowOptions) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const recent = (hits.get(ip) ?? []).filter((time) => now - time < opts.windowMs);
    if (recent.length >= opts.max) {
      hits.set(ip, recent);
      const retrySeconds = Math.max(1, Math.ceil((recent[0] + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySeconds));
      res.status(429).json({ error: opts.message, code: opts.code ?? 'RATE_LIMITED' });
    } else {
      recent.push(now);
      hits.set(ip, recent);
      next();
    }
    if (hits.size > 5000) {
      for (const [key, timestamps] of hits) {
        const active = timestamps.filter((time) => now - time < opts.windowMs);
        if (active.length) hits.set(key, active);
        else hits.delete(key);
      }
    }
  };
}

export function createScenePayloadGuard(maxChars: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const markdown = req.body?.markdown;
    if (typeof markdown === 'string' && markdown.length > maxChars) {
      res.status(413).json({
        error: `Markdown input exceeds public demo limit (${maxChars.toLocaleString()} chars).`,
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }
    next();
  };
}
