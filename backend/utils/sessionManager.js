import crypto from "crypto";
import User from "../models/userModel.js";
import { getRedisClient, isRedisReady } from "./redisClient.js";

function parsePositiveInt(raw, fallback) {
  const n = Number.parseInt(raw || "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const ACCESS_TOKEN_TTL_SECONDS = parsePositiveInt(
  process.env.ACCESS_TOKEN_TTL_SECONDS,
  15 * 60 // 15 minutes
);

export const REFRESH_TOKEN_TTL_SECONDS = parsePositiveInt(
  process.env.REFRESH_TOKEN_TTL_SECONDS,
  7 * 24 * 60 * 60 // 7 days
);

const USED_REFRESH_RETENTION_SECONDS = parsePositiveInt(
  process.env.USED_REFRESH_RETENTION_SECONDS,
  24 * 60 * 60 // 24 hours to catch replay/reuse
);

const KEYS = {
  access: (token) => `auth:access:${token}`,
  refresh: (hash) => `auth:refresh:${hash}`,
  session: (sessionId) => `auth:session:${sessionId}`,
  userSessions: (userId) => `auth:user_sessions:${String(userId)}`,
};

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

export function parseDeviceName(userAgent = "") {
  const ua = String(userAgent);
  if (!ua) return "Unknown Device";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";
  else if (/curl/i.test(ua)) browser = "cURL";
  else if (/Postman/i.test(ua)) browser = "Postman";

  let os = "";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/iPhone|iPad/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return os ? `${browser} on ${os}` : browser;
}

/**
 * Extracts bearer/query/body token from an Express request.
 */
export function extractTokenFromRequest(req) {
  const authHeader = req.headers?.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (req.body?.token) return String(req.body.token).trim();
  if (req.query?.token) return String(req.query.token).trim();
  return "";
}

/**
 * Creates a new multi-device session with short-lived access token + rotatable refresh token.
 */
export async function createSession({ userId, userAgent = "", ip = "", deviceName = "" }) {
  const uid = String(userId);
  const sessionId = crypto.randomUUID();
  const familyId = crypto.randomUUID();
  const accessToken = generateOpaqueToken(32);
  const refreshToken = generateOpaqueToken(48);
  const refreshHash = hashToken(refreshToken);
  const now = new Date().toISOString();

  const sessionRecord = {
    sessionId,
    userId: uid,
    familyId,
    deviceName: deviceName || parseDeviceName(userAgent),
    userAgent: String(userAgent).slice(0, 256),
    ip: String(ip),
    createdAt: now,
    lastActiveAt: now,
    currentAccessToken: accessToken,
    currentRefreshHash: refreshHash,
  };

  if (isRedisReady()) {
    const client = getRedisClient();
    await Promise.all([
      client.set(
        KEYS.access(accessToken),
        JSON.stringify({ userId: uid, sessionId }),
        { EX: ACCESS_TOKEN_TTL_SECONDS }
      ),
      client.set(
        KEYS.refresh(refreshHash),
        JSON.stringify({ userId: uid, sessionId, familyId, status: "active" }),
        { EX: REFRESH_TOKEN_TTL_SECONDS }
      ),
      client.set(
        KEYS.session(sessionId),
        JSON.stringify(sessionRecord),
        { EX: REFRESH_TOKEN_TTL_SECONDS }
      ),
      client.sAdd(KEYS.userSessions(uid), sessionId),
      client.expire(KEYS.userSessions(uid), REFRESH_TOKEN_TTL_SECONDS),
    ]);
  }

  return {
    accessToken,
    refreshToken,
    sessionId,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  };
}

/**
 * Resolves an access token to { userId, sessionId } using Redis.
 * Returns null if missing, expired, or session was revoked.
 */
export async function resolveAccessToken(token) {
  if (!token || !isRedisReady()) {
    return null;
  }
  try {
    const client = getRedisClient();
    const rawAccess = await client.get(KEYS.access(token));
    if (!rawAccess) {
      return null;
    }

    const { userId, sessionId } = JSON.parse(rawAccess);
    const rawSession = await client.get(KEYS.session(sessionId));
    if (!rawSession) {
      // Session was revoked; clean up orphaned access key
      await client.del(KEYS.access(token));
      return null;
    }

    // Update lastActiveAt asynchronously without blocking request
    const session = JSON.parse(rawSession);
    session.lastActiveAt = new Date().toISOString();
    client
      .set(KEYS.session(sessionId), JSON.stringify(session), { EX: REFRESH_TOKEN_TTL_SECONDS })
      .catch(() => {});

    return { userId, sessionId };
  } catch (err) {
    console.error("[Session] Failed to resolve access token:", err?.message || err);
    return null;
  }
}

/**
 * Multi-device user lookup helper for existing controllers.
 * Resolves via Redis session first; falls back to MongoDB User.token only when Redis is offline.
 */
export async function findUserByToken(token) {
  if (!token) {
    return null;
  }

  if (isRedisReady()) {
    const resolved = await resolveAccessToken(token);
    if (!resolved) {
      return null;
    }
    return User.findById(resolved.userId);
  }

  return User.findOne({ token });
}

/**
 * Rotates a refresh token.
 * If an already-used refresh token is presented, revokes the entire session (reuse detection).
 */
export async function rotateRefreshToken({ refreshToken, userAgent = "", ip = "" }) {
  if (!refreshToken) {
    return { ok: false, status: 400, code: "MISSING_REFRESH_TOKEN", message: "Refresh token is required." };
  }
  if (!isRedisReady()) {
    return { ok: false, status: 503, code: "SESSION_STORE_UNAVAILABLE", message: "Session service is temporarily unavailable." };
  }

  const client = getRedisClient();
  const refreshHash = hashToken(refreshToken);
  const rawRefresh = await client.get(KEYS.refresh(refreshHash));

  if (!rawRefresh) {
    return { ok: false, status: 401, code: "INVALID_REFRESH_TOKEN", message: "Invalid or expired refresh token." };
  }

  const record = JSON.parse(rawRefresh);

  // Token reuse detection: an already-rotated token was replayed
  if (record.status === "used") {
    console.warn(`[Security] Refresh token reuse detected! Revoking session ${record.sessionId} for user ${record.userId}.`);
    await revokeSession(record.userId, record.sessionId);
    return {
      ok: false,
      status: 401,
      code: "TOKEN_REUSE_DETECTED",
      message: "Refresh token reuse detected. Session has been revoked for security.",
    };
  }

  const rawSession = await client.get(KEYS.session(record.sessionId));
  if (!rawSession) {
    await client.del(KEYS.refresh(refreshHash));
    return { ok: false, status: 401, code: "SESSION_REVOKED", message: "Session has been revoked." };
  }

  const session = JSON.parse(rawSession);
  const newAccessToken = generateOpaqueToken(32);
  const newRefreshToken = generateOpaqueToken(48);
  const newRefreshHash = hashToken(newRefreshToken);
  const oldAccessToken = session.currentAccessToken;

  session.lastActiveAt = new Date().toISOString();
  session.currentAccessToken = newAccessToken;
  session.currentRefreshHash = newRefreshHash;
  if (userAgent) session.userAgent = String(userAgent).slice(0, 256);
  if (ip) session.ip = String(ip);

  await Promise.all([
    // Mark old refresh token as used (retained briefly to catch replay/reuse)
    client.set(
      KEYS.refresh(refreshHash),
      JSON.stringify({ ...record, status: "used", usedAt: new Date().toISOString() }),
      { EX: USED_REFRESH_RETENTION_SECONDS }
    ),
    // Invalidate previous access token
    oldAccessToken ? client.del(KEYS.access(oldAccessToken)) : Promise.resolve(),
    // Issue new access & refresh tokens
    client.set(
      KEYS.access(newAccessToken),
      JSON.stringify({ userId: record.userId, sessionId: record.sessionId }),
      { EX: ACCESS_TOKEN_TTL_SECONDS }
    ),
    client.set(
      KEYS.refresh(newRefreshHash),
      JSON.stringify({
        userId: record.userId,
        sessionId: record.sessionId,
        familyId: record.familyId,
        status: "active",
      }),
      { EX: REFRESH_TOKEN_TTL_SECONDS }
    ),
    client.set(
      KEYS.session(record.sessionId),
      JSON.stringify(session),
      { EX: REFRESH_TOKEN_TTL_SECONDS }
    ),
    client.expire(KEYS.userSessions(record.userId), REFRESH_TOKEN_TTL_SECONDS),
  ]);

  return {
    ok: true,
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
    sessionId: record.sessionId,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  };
}

/**
 * Lists all active device sessions for a user.
 */
export async function getUserSessions(userId, currentSessionId = "") {
  if (!isRedisReady()) {
    return [];
  }
  const client = getRedisClient();
  const uid = String(userId);
  const sessionIds = await client.sMembers(KEYS.userSessions(uid));
  if (!sessionIds || sessionIds.length === 0) {
    return [];
  }

  const sessions = [];
  const expiredIds = [];

  await Promise.all(
    sessionIds.map(async (sid) => {
      const raw = await client.get(KEYS.session(sid));
      if (!raw) {
        expiredIds.push(sid);
        return;
      }
      const s = JSON.parse(raw);
      sessions.push({
        sessionId: s.sessionId,
        deviceName: s.deviceName,
        ip: s.ip,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        isCurrent: s.sessionId === currentSessionId,
      });
    })
  );

  if (expiredIds.length > 0) {
    await client.sRem(KEYS.userSessions(uid), expiredIds);
  }

  return sessions.sort((a, b) => new Date(b.lastActiveAt) - new Date(a.lastActiveAt));
}

/**
 * Revokes a single device session (verifying ownership).
 */
export async function revokeSession(userId, sessionId) {
  if (!isRedisReady() || !sessionId) {
    return false;
  }
  const client = getRedisClient();
  const uid = String(userId);
  const raw = await client.get(KEYS.session(sessionId));

  if (raw) {
    const session = JSON.parse(raw);
    if (String(session.userId) !== uid) {
      return false;
    }
    await Promise.all([
      session.currentAccessToken ? client.del(KEYS.access(session.currentAccessToken)) : Promise.resolve(),
      session.currentRefreshHash ? client.del(KEYS.refresh(session.currentRefreshHash)) : Promise.resolve(),
      client.del(KEYS.session(sessionId)),
      client.sRem(KEYS.userSessions(uid), sessionId),
    ]);
    return true;
  }

  await client.sRem(KEYS.userSessions(uid), sessionId);
  return false;
}

/**
 * Revokes all active sessions for a user across all devices.
 */
export async function revokeAllSessions(userId) {
  const uid = String(userId);
  let revokedCount = 0;

  if (isRedisReady()) {
    const client = getRedisClient();
    const sessionIds = await client.sMembers(KEYS.userSessions(uid));

    await Promise.all(
      (sessionIds || []).map(async (sid) => {
        const raw = await client.get(KEYS.session(sid));
        if (raw) {
          const s = JSON.parse(raw);
          await Promise.all([
            s.currentAccessToken ? client.del(KEYS.access(s.currentAccessToken)) : Promise.resolve(),
            s.currentRefreshHash ? client.del(KEYS.refresh(s.currentRefreshHash)) : Promise.resolve(),
            client.del(KEYS.session(sid)),
          ]);
          revokedCount += 1;
        }
      })
    );

    await client.del(KEYS.userSessions(uid));
  }

  await User.updateOne({ _id: userId }, { token: "" });
  return revokedCount;
}
