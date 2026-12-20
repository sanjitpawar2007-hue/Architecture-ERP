const rateLimitStore = new Map();

const MAX_STORE_ENTRIES = 10000;

export function resetRateLimitStore() {
  rateLimitStore.clear();
}

function pruneExpiredEntries(now) {
  if (rateLimitStore.size < MAX_STORE_ENTRIES) return;
  for (const [key, entry] of rateLimitStore.entries()) {
    if (!entry || entry.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
  // If still oversized under heavy load, evict oldest entries
  while (rateLimitStore.size >= MAX_STORE_ENTRIES) {
    const oldestKey = rateLimitStore.keys().next().value;
    if (oldestKey === undefined) break;
    rateLimitStore.delete(oldestKey);
  }
}

export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 25,
  keyPrefix = 'auth',
  message = 'Too many requests from this IP. Please wait and try again.'
} = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const resolvedMax = Math.max(Number(typeof max === 'function' ? max(req) : max) || 1, 1);
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const routeKey = String(req.path || req.originalUrl || '/');
    const bucketKey = `${keyPrefix}:${routeKey}:${ip}`;

    let entry = rateLimitStore.get(bucketKey);
    if (!entry || entry.resetAt <= now) {
      pruneExpiredEntries(now);
      entry = {
        count: 0,
        resetAt: now + windowMs
      };
    }

    entry.count += 1;
    rateLimitStore.set(bucketKey, entry);

    const remaining = Math.max(resolvedMax - entry.count, 0);
    res.setHeader('X-RateLimit-Limit', String(resolvedMax));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (entry.count > resolvedMax) {
      const retryAfterSeconds = Math.max(Math.ceil((entry.resetAt - now) / 1000), 1);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: message,
        retryAfterSeconds
      });
    }

    return next();
  };
}
