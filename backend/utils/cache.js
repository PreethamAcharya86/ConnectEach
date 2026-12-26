import { getRedisClient, isRedisReady } from "./redisClient.js";

const DEFAULT_TTL_SECONDS = Number.parseInt(process.env.REDIS_CACHE_TTL || "300", 10);

function resolveTtl(ttlSeconds) {
  if (typeof ttlSeconds === "number" && Number.isFinite(ttlSeconds) && ttlSeconds > 0) {
    return Math.floor(ttlSeconds);
  }
  return Number.isFinite(DEFAULT_TTL_SECONDS) && DEFAULT_TTL_SECONDS > 0
    ? DEFAULT_TTL_SECONDS
    : 300;
}

/**
 * Retrieves and parses a JSON value from Redis cache.
 * Fails open (returns null) if Redis is unavailable or the key is missing.
 */
export async function getCache(key) {
  if (!key || !isRedisReady()) {
    return null;
  }
  try {
    const raw = await getRedisClient().get(key);
    if (raw === null) {
      return null;
    }
    return JSON.parse(raw);
  } catch (err) {
    console.error(`[Cache] Failed to get key "${key}":`, err?.message || err);
    return null;
  }
}

/**
 * Stores a JSON-serializable value in Redis cache with a configurable TTL (in seconds).
 * Note: Do NOT cache authentication tokens, authorization state, or personalized user data.
 */
export async function setCache(key, value, ttlSeconds) {
  if (!key || value === undefined || !isRedisReady()) {
    return false;
  }
  try {
    const ttl = resolveTtl(ttlSeconds);
    const payload = JSON.stringify(value);
    await getRedisClient().set(key, payload, { EX: ttl });
    return true;
  } catch (err) {
    console.error(`[Cache] Failed to set key "${key}":`, err?.message || err);
    return false;
  }
}

/**
 * Invalidates one or more exact cache keys.
 */
export async function invalidateCache(keys) {
  if (!isRedisReady()) {
    return 0;
  }
  const keyList = Array.isArray(keys) ? keys.filter(Boolean) : [keys].filter(Boolean);
  if (keyList.length === 0) {
    return 0;
  }
  try {
    return await getRedisClient().del(keyList);
  } catch (err) {
    console.error("[Cache] Failed to invalidate keys:", err?.message || err);
    return 0;
  }
}

/**
 * Invalidates all cache keys matching a glob pattern (e.g., "posts:public:*")
 * using non-blocking SCAN rather than KEYS.
 */
export async function invalidateCacheByPattern(pattern) {
  if (!pattern || !isRedisReady()) {
    return 0;
  }
  try {
    const client = getRedisClient();
    const batch = [];
    let deleted = 0;

    for await (const entry of client.scanIterator({ MATCH: pattern, COUNT: 100 })) {
      const keys = Array.isArray(entry) ? entry : [entry];
      for (const key of keys) {
        if (key) batch.push(key);
      }
      if (batch.length >= 100) {
        deleted += await client.del(batch.splice(0, batch.length));
      }
    }

    if (batch.length > 0) {
      deleted += await client.del(batch);
    }

    return deleted;
  } catch (err) {
    console.error(`[Cache] Failed to invalidate pattern "${pattern}":`, err?.message || err);
    return 0;
  }
}

/**
 * Cache-aside helper: returns cached value if present, otherwise invokes fetcher,
 * caches the result, and returns it.
 */
export async function getOrSetCache(key, fetcher, ttlSeconds) {
  const cached = await getCache(key);
  if (cached !== null) {
    return cached;
  }

  const fresh = await fetcher();
  if (fresh !== undefined && fresh !== null) {
    await setCache(key, fresh, ttlSeconds);
  }
  return fresh;
}
