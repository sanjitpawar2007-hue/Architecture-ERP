// In-memory request cache for GET API calls.
// - Stale-while-fast: fresh entries return without a network call.
// - In-flight requests for the same key are shared (no duplicate calls).
// - Cache is scoped to the signed-in studio account and cleared on login/logout.
// - Nothing is written to localStorage, so records and tokens stay in memory only.

const cache = new Map();
let scope = 'anon';

export function setCacheScope(nextScope) {
  const value = String(nextScope || 'anon');
  if (value !== scope) {
    cache.clear();
    scope = value;
  }
}

export function clearCache() {
  cache.clear();
}

export function peekCached(path) {
  const entry = cache.get(path);
  return entry ? entry.data : undefined;
}

export function isFresh(path, ttlMs = 20000) {
  const entry = cache.get(path);
  return Boolean(entry && entry.data !== undefined && Date.now() - entry.updatedAt < ttlMs);
}

export function fetchCached(path, fetcher, ttlMs = 20000) {
  const entry = cache.get(path);
  if (entry && entry.data !== undefined) {
    if (Date.now() - entry.updatedAt < ttlMs) {
      return Promise.resolve(entry.data);
    }
    // Stale entry: return it at once and refresh silently in the background.
    if (!entry.promise) {
      const promise = Promise.resolve()
        .then(fetcher)
        .then((data) => {
          const current = cache.get(path);
          if (current?.promise === promise) {
            cache.set(path, { data, updatedAt: Date.now(), promise: null });
          }
          return data;
        })
        .catch(() => {
          const current = cache.get(path);
          if (current?.promise === promise) {
            cache.set(path, { data: current.data, updatedAt: current.updatedAt, promise: null });
          }
          return entry.data;
        });
      entry.promise = promise;
    }
    return Promise.resolve(entry.data);
  }
  if (entry?.promise) {
    return entry.promise;
  }

  const promise = Promise.resolve()
    .then(fetcher)
    .then((data) => {
      const current = cache.get(path);
      if (current?.promise === promise) {
        cache.set(path, { data, updatedAt: Date.now(), promise: null });
      }
      return data;
    })
    .catch((err) => {
      const current = cache.get(path);
      if (current?.promise === promise) {
        if (current.data !== undefined) {
          cache.set(path, { data: current.data, updatedAt: current.updatedAt, promise: null });
        } else {
          cache.delete(path);
        }
      }
      throw err;
    });

  cache.set(path, { ...(entry || {}), promise });
  return promise;
}

export function invalidateCache(prefixes = []) {
  if (!prefixes.length) return;
  for (const key of Array.from(cache.keys())) {
    // Cache keys look like "GET /clients?search=...", so match prefixes on the path part.
    const pathPart = key.startsWith('GET ') ? key.slice(4) : key;
    if (prefixes.some((prefix) => pathPart.startsWith(prefix))) {
      cache.delete(key);
    }
  }
}

// Clear only the cache areas affected by a successful create/edit/upload/delete call.
export function invalidateAfterMutation(path) {
  const p = String(path || '');

  if (p.startsWith('/auth')) {
    // Login, logout and password calls are handled by AuthContext.
    return;
  }

  if (p.startsWith('/recycle-bin')) {
    // Restores and permanent deletes can touch any entity.
    clearCache();
    return;
  }

  const prefixes = new Set();
  const add = (...list) => list.forEach((item) => prefixes.add(item));

  if (p.startsWith('/clients')) {
    add('/clients', '/projects', '/dashboard', '/reports', '/recycle-bin');
  }
  if (p.startsWith('/projects')) {
    add('/projects', '/clients', '/dashboard', '/reports', '/calendar');
    if (p.includes('/files')) {
      add('/files', '/storage', '/recycle-bin');
    }
  }
  if (p.startsWith('/files')) {
    add('/files', '/projects', '/clients', '/dashboard', '/reports', '/storage', '/recycle-bin');
  }
  if (p.startsWith('/payments')) {
    add('/payments', '/clients', '/projects', '/dashboard', '/reports');
  }
  if (p.startsWith('/reminders')) {
    add('/reminders', '/dashboard', '/calendar');
  }
  if (p.startsWith('/milestones')) {
    add('/milestones', '/projects', '/dashboard', '/calendar');
  }
  if (p.startsWith('/suggestions')) {
    add('/suggestions', '/projects', '/dashboard');
  }
  if (p.startsWith('/storage')) {
    add('/storage', '/dashboard');
  }
  if (p.startsWith('/settings')) {
    add('/settings', '/dashboard');
  }
  if (p.startsWith('/reports') || p.startsWith('/reports/')) {
    add('/reports');
  }

  invalidateCache(Array.from(prefixes));
}
