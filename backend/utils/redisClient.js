  import { createClient } from "redis";

let redisClient = null;
let isConnecting = false;

/**
 * Builds the Redis client configuration from environment variables.
 * Prefers REDIS_URL; falls back to REDIS_HOST / REDIS_PORT / REDIS_PASSWORD.
 */
function buildRedisOptions() {
  const url =
    process.env.REDIS_URL ||
    `redis://${process.env.REDIS_HOST || "localhost"}:${process.env.REDIS_PORT || "6379"}`;

  const options = {
    url,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy(retries) {
        if (retries > 10) {
          console.error("[Redis] Max reconnection attempts reached. Giving up automatic reconnect.");
          return new Error("Redis max retries reached");
        }
        const delay = Math.min(retries * 200, 3000);
        return delay;
      },
    },
  };

  if (process.env.REDIS_PASSWORD) {
    options.password = process.env.REDIS_PASSWORD;
  }

  return options;
}

/**
 * Returns the singleton Redis client instance, creating it on first call.
 */
export function getRedisClient() {
  if (redisClient) {
    return redisClient;
  }

  redisClient = createClient(buildRedisOptions());

  redisClient.on("connect", () => {
    console.log("[Redis] TCP connection established");
  });

  redisClient.on("ready", () => {
    console.log("[Redis] Client ready");
  });

  redisClient.on("reconnecting", () => {
    console.warn("[Redis] Reconnecting...");
  });

  redisClient.on("end", () => {
    console.log("[Redis] Connection closed");
  });

  redisClient.on("error", (err) => {
    // Log without crashing the Express process so API remains available if Redis is down.
    const detail = err?.message || err?.code || String(err);
    console.error("[Redis] Client error:", detail);
  });

  return redisClient;
}

/**
 * Connects the singleton Redis client if it is not already open.
 * Returns true if connected, false otherwise.
 */
export async function connectRedis() {
  const client = getRedisClient();

  if (client.isOpen) {
    return true;
  }

  if (isConnecting) {
    return false;
  }

  isConnecting = true;
  try {
    await client.connect();
    return true;
  } catch (err) {
    console.error("[Redis] Failed to connect:", err?.message || err);
    return false;
  } finally {
    isConnecting = false;
  }
}

/**
 * Checks whether the Redis client is currently connected and ready for commands.
 */
export function isRedisReady() {
  return Boolean(redisClient && redisClient.isReady);
}

/**
 * Pings Redis to verify connectivity. Returns true on PONG, false otherwise.
 */
export async function pingRedis() {
  if (!isRedisReady()) {
    return false;
  }
  try {
    const res = await redisClient.ping();
    return res === "PONG";
  } catch (err) {
    console.error("[Redis] Ping failed:", err?.message || err);
    return false;
  }
}

/**
 * Gracefully closes the Redis connection during application shutdown.
 */
export async function disconnectRedis() {
  if (!redisClient) {
    return;
  }
  try {
    if (redisClient.isOpen) {
      await redisClient.quit();
    }
  } catch (err) {
    console.error("[Redis] Error during quit, forcing disconnect:", err?.message || err);
    try {
      await redisClient.disconnect();
    } catch {
      // Ignore secondary disconnect errors during shutdown.
    }
  } finally {
    redisClient = null;
  }
}
