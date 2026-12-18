import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { getRedisClient } from "../utils/redisClient.js";

/**
 * Creates a Redis-backed Express rate limiter reusing the existing singleton Redis client.
 * Fails open (`passOnStoreError: true`) so a temporary Redis outage never blocks API traffic.
 */
function createRedisRateLimiter({ prefix, windowMs, limit, message, skip }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: true,
    skip,
    message: {
      ErrMsg: message,
      message,
    },
    store: new RedisStore({
      prefix: `rl:${prefix}:`,
      sendCommand: (...args) => getRedisClient().sendCommand(args),
    }),
  });
}

// Login: 5 requests per 15 minutes
export const loginLimiter = createRedisRateLimiter({
  prefix: "login",
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: "Too many login attempts. Please try again after 15 minutes.",
});

// Registration: 5 requests per hour
export const registerLimiter = createRedisRateLimiter({
  prefix: "register",
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: "Too many registration attempts. Please try again after an hour.",
});

// User search: 30 requests per minute
export const userSearchLimiter = createRedisRateLimiter({
  prefix: "user-search",
  windowMs: 60 * 1000,
  limit: 30,
  message: "Too many search requests. Please slow down and try again in a minute.",
});

// Post creation: 10 requests per minute
export const postCreateLimiter = createRedisRateLimiter({
  prefix: "post-create",
  windowMs: 60 * 1000,
  limit: 10,
  message: "Too many posts created. Please wait a minute before posting again.",
});

// Comment creation: 20 requests per minute
export const commentCreateLimiter = createRedisRateLimiter({
  prefix: "comment-create",
  windowMs: 60 * 1000,
  limit: 20,
  message: "Too many comments posted. Please wait a minute before commenting again.",
});

// Connection requests: 10 requests per minute
export const connectionRequestLimiter = createRedisRateLimiter({
  prefix: "connection-request",
  windowMs: 60 * 1000,
  limit: 10,
  message: "Too many connection requests sent. Please wait a minute and try again.",
});

// General API: 100 requests per minute (skips /health check)
export const generalApiLimiter = createRedisRateLimiter({
  prefix: "general",
  windowMs: 60 * 1000,
  limit: 100,
  message: "Too many requests from this IP. Please try again in a minute.",
  skip: (req) => req.path === "/health",
});
