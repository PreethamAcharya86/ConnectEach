import { getRedisClient, isRedisReady } from "./redisClient.js";

const SOCKET_SET_TTL_SECONDS = 24 * 60 * 60; // 24 hours safety TTL
const LAST_SEEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

const PRESENCE_KEYS = {
  onlineSet: "presence:online",
  userSockets: (userId) => `presence:sockets:${String(userId)}`,
  lastSeen: (userId) => `presence:last_seen:${String(userId)}`,
};

/**
 * Marks a user's socket as online in Redis.
 * Supports multiple concurrent tabs/devices per user.
 */
export async function markUserOnline(userId, socketId) {
  const uid = String(userId);
  const now = new Date().toISOString();

  if (!isRedisReady()) {
    return { isFirstConnection: true, lastSeen: now };
  }

  try {
    const client = getRedisClient();
    const prevCount = await client.sCard(PRESENCE_KEYS.userSockets(uid));

    await Promise.all([
      client.sAdd(PRESENCE_KEYS.userSockets(uid), socketId),
      client.expire(PRESENCE_KEYS.userSockets(uid), SOCKET_SET_TTL_SECONDS),
      client.sAdd(PRESENCE_KEYS.onlineSet, uid),
      client.set(PRESENCE_KEYS.lastSeen(uid), now, { EX: LAST_SEEN_TTL_SECONDS }),
    ]);

    return {
      isFirstConnection: prevCount === 0,
      lastSeen: now,
    };
  } catch (err) {
    console.error("[Presence] markUserOnline error:", err?.message || err);
    return { isFirstConnection: false, lastSeen: now };
  }
}

/**
 * Removes a socket from a user's active sockets set.
 * Marks the user offline only when no active sockets remain.
 */
export async function markUserOffline(userId, socketId) {
  const uid = String(userId);
  const now = new Date().toISOString();

  if (!isRedisReady()) {
    return { wentOffline: true, lastSeen: now };
  }

  try {
    const client = getRedisClient();
    await client.sRem(PRESENCE_KEYS.userSockets(uid), socketId);
    const remaining = await client.sCard(PRESENCE_KEYS.userSockets(uid));

    if (remaining === 0) {
      await Promise.all([
        client.sRem(PRESENCE_KEYS.onlineSet, uid),
        client.set(PRESENCE_KEYS.lastSeen(uid), now, { EX: LAST_SEEN_TTL_SECONDS }),
      ]);
      return { wentOffline: true, lastSeen: now };
    }

    return { wentOffline: false, lastSeen: now };
  } catch (err) {
    console.error("[Presence] markUserOffline error:", err?.message || err);
    return { wentOffline: false, lastSeen: now };
  }
}

/**
 * Fetches online status and lastSeen timestamps for an array of user IDs.
 */
export async function getPresenceForUsers(userIds = []) {
  const uniqueIds = [...new Set(userIds.filter(Boolean).map(String))];
  const result = {};

  if (uniqueIds.length === 0 || !isRedisReady()) {
    return result;
  }

  try {
    const client = getRedisClient();
    const [onlineFlags, lastSeenValues] = await Promise.all([
      Promise.all(uniqueIds.map((uid) => client.sIsMember(PRESENCE_KEYS.onlineSet, uid))),
      client.mGet(uniqueIds.map((uid) => PRESENCE_KEYS.lastSeen(uid))),
    ]);

    uniqueIds.forEach((uid, idx) => {
      result[uid] = {
        online: Boolean(onlineFlags[idx]),
        lastSeen: lastSeenValues[idx] || null,
      };
    });

    return result;
  } catch (err) {
    console.error("[Presence] getPresenceForUsers error:", err?.message || err);
    return result;
  }
}
