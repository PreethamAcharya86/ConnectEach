import { invalidateCache, invalidateCacheByPattern } from "./cache.js";

function parseTtl(rawValue, fallback) {
  const parsed = Number.parseInt(rawValue || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const PROFILE_CACHE_TTLS = {
  ALL_PROFILES: parseTtl(process.env.REDIS_PROFILE_ALL_TTL, 120),
  USER_PROFILE: parseTtl(process.env.REDIS_PROFILE_TTL, 180),
  SEARCH_PROFILES: parseTtl(process.env.REDIS_SEARCH_TTL, 60),
};

export const PROFILE_CACHE_KEYS = {
  ALL: "profiles:all",
  byUsername: (username) => `profiles:user:${String(username).trim().toLowerCase()}`,
  search: (query) => `profiles:search:${encodeURIComponent(String(query).trim().toLowerCase())}`,
};

/**
 * Strips sensitive fields (password, password hashes, auth tokens, internal flags)
 * before storing profile payloads in Redis.
 */
export function sanitizeProfileForCache(profileDoc) {
  if (!profileDoc) {
    return null;
  }

  const plain = typeof profileDoc.toObject === "function"
    ? profileDoc.toObject()
    : { ...profileDoc };

  if (plain.userId && typeof plain.userId === "object") {
    const userObj = { ...plain.userId };
    delete userObj.password;
    delete userObj.token;
    delete userObj.active;
    delete userObj.__v;
    plain.userId = userObj;
  }

  delete plain.password;
  delete plain.token;
  delete plain.__v;

  return plain;
}

export function sanitizeProfilesForCache(profileDocs) {
  if (!Array.isArray(profileDocs)) {
    return [];
  }
  return profileDocs.map(sanitizeProfileForCache).filter(Boolean);
}

/**
 * Invalidates all profile-related caches affected by a user or profile mutation.
 * Fails open: logs errors without throwing so API writes still succeed if Redis is down.
 */
export async function invalidateProfileCaches({ username, previousUsername } = {}) {
  try {
    const exactKeys = [PROFILE_CACHE_KEYS.ALL];

    if (username) {
      exactKeys.push(PROFILE_CACHE_KEYS.byUsername(username));
    }
    if (previousUsername && previousUsername !== username) {
      exactKeys.push(PROFILE_CACHE_KEYS.byUsername(previousUsername));
    }

    await Promise.all([
      invalidateCache(exactKeys),
      invalidateCacheByPattern("profiles:search:*"),
    ]);
  } catch (err) {
    console.error("[ProfileCache] Failed to invalidate profile caches:", err?.message || err);
  }
}
