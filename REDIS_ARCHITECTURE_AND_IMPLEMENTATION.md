# ConnectEach — Stage-by-Stage Implementation & Tech Stack Guide

This document explains every stage of modernizing the ConnectEach backend and infrastructure—from containerization to Redis caching, TTL management, cache invalidation, and fail-open error handling—along with why each technology was chosen and where it is applied.

---

## Stage 1: Core Tech Stack & Why Each Technology Is Used

| Layer | Technology | Application in ConnectEach | Why It Was Used |
| --- | --- | --- | --- |
| **Frontend** | **Next.js 15 (Pages Router)** + **React 19** | UI pages (`dashboard`, `discover`, `profile`, `teams`, `viewProfilePage/[username]`, `team/[teamId]`) | Supports both client-side interactivity and Server-Side Rendering (`getServerSideProps`) with `output: "standalone"` for minimal Docker images. |
| **State & HTTP** | **Redux Toolkit** + **Axios** | `frontend/src/config/index.jsx` & Redux action thunks | Centralizes async API calls and automatically switches between `NEXT_PUBLIC_API_URL` (browser) and `INTERNAL_API_URL` (SSR inside Docker). |
| **Backend API** | **Node.js 22 (ESM)** + **Express.js 4** | `backend/server.js`, `routes/*`, `controllers/*` | Lightweight REST API with native `fetch` (for Groq AI & health checks) and clean middleware routing. |
| **Database** | **MongoDB Atlas** + **Mongoose 8** | `backend/models/*` (`User`, `Profile`, `Post`, `Comment`, `ConnectionRequest`, `Group`) | Flexible document schema for nested profile arrays (`skills`, `education`, `pastWork`) and cloud persistence via `ATLASDB_URL`. |
| **In-Memory Cache** | **Redis 7 (Alpine)** + **`redis` v4 client** | `backend/utils/redisClient.js`, `backend/utils/cache.js`, `backend/utils/profileCache.js` | Sub-millisecond reads for frequently accessed profile endpoints, reducing repeated MongoDB Atlas round trips. |
| **Media & PDFs** | **Multer**, **Sharp**, **PDFKit** | `backend/controllers/user.js` & `uploads/` | Handles file uploads, native image processing, and dynamic PDF resume generation (`/download-resume`). |
| **AI Features** | **Groq AI API** | `backend/routes/ai_routes.js` | Fast LLM inference for `/polish-bio` using `GROQ_API_KEY`. |
| **Containers** | **Docker** & **Docker Compose** | `frontend/Dockerfile`, `backend/Dockerfile`, `docker-compose.yml` | Reproducible multi-service environment with isolated networking, health checks, and persistent volumes. |

---

## Stage 2: Dockerization & Service Networking

1. **Multi-Stage Next.js Build (`frontend/Dockerfile`)**
   - **`deps` stage:** Installs dependencies with `npm ci`.
   - **`builder` stage:** Bakes `NEXT_PUBLIC_API_URL` into the client bundle and builds Next.js `output: "standalone"`.
   - **`runner` stage:** Minimal `node:22-alpine` image running as non-root user `nextjs`, containing only `.next/standalone`, `.next/static`, and `public/`.
2. **Backend Image (`backend/Dockerfile`)**
   - Uses `node:22-slim` (Debian/glibc) instead of Alpine so native C++ addons (**Sharp** and **Bcrypt**) work reliably without compilation issues.
   - Runs as non-root user `node` with writable `/app/uploads` and a built-in `HEALTHCHECK` polling `GET /health`.
3. **Docker Compose (`docker-compose.yml`)**
   - Connects `redis`, `backend`, and `frontend` on `connecteach-network`.
   - **Redis Security:** `redis` exposes port `6379` only on the internal Docker bridge network (not published to host ports).
   - **Atlas Integration:** `backend` loads `ATLASDB_URL` and `GROQ_API_KEY` from `backend/.env` without needing a local MongoDB container.

---

## Stage 3: Redis Connection Management & Resilience

Implemented in `backend/utils/redisClient.js`:
- **Environment Configuration:** Reads `REDIS_URL` (default `redis://redis:6379` in Docker) with fallback to `REDIS_HOST`, `REDIS_PORT`, and `REDIS_PASSWORD`.
- **Error Handling & Reconnect Backoff:** Attaches an `"error"` listener so Redis outages never crash Express, and uses exponential backoff up to 10 retries.
- **Health Check (`GET /health`):** Calls `pingRedis()` (`PING` → `PONG`) alongside MongoDB `readyState` to report live service health.
- **Graceful Shutdown:** On `SIGINT` or `SIGTERM`, `backend/server.js` stops accepting HTTP requests, runs `disconnectRedis()` (`QUIT`), and closes Mongoose cleanly.

---

## Stage 4: Reusable Caching Utility (`backend/utils/cache.js`)

Provides generic, fail-open cache primitives:
- `getCache(key)` — Reads and JSON-parses cached data; returns `null` on miss or if Redis is unavailable.
- `setCache(key, value, ttlSeconds)` — Stores JSON with an `EX` expiration (defaults to `REDIS_CACHE_TTL`, `300s`).
- `invalidateCache(keys)` — Deletes one or more exact keys.
- `invalidateCacheByPattern(pattern)` — Uses non-blocking `SCAN` (`scanIterator`) to delete matching keys (e.g., `profiles:search:*`) without blocking Redis like `KEYS *` would.
- `getOrSetCache(key, fetcher, ttlSeconds)` — Cache-aside helper.

---

## Stage 5: Safe Profile Caching, TTLs & Cache Invalidation

Implemented in `backend/utils/profileCache.js` and integrated into `backend/controllers/user.js`:

### 1. What Is Cached (and With What TTL)
| Endpoint | Controller | Cache Key | Default TTL | Why |
| --- | --- | --- | --- | --- |
| `GET /get-all-profiles` | `getAllProfiles` | `profiles:all` | `120s` (`REDIS_PROFILE_ALL_TTL`) | High-read discovery directory shared across users. |
| `GET /getUserProfile?username=...` | `getUser_Profile` | `profiles:user:<username>` | `180s` (`REDIS_PROFILE_TTL`) | Public profile page (hit by both SSR and browser). |
| `GET /search-users?userData=...` | `searchUser` | `profiles:search:<query>` | `60s` (`REDIS_SEARCH_TTL`) | Repeated search queries; shorter TTL keeps results fresh. |

### 2. What Is Intentionally NOT Cached
- **`register` & `login`:** Authentication and credential verification must always hit MongoDB directly.
- **`getUserAndProfile` (`GET /get-user-and-profile?token=...`):** Token-authenticated private account lookup; never cached to avoid storing auth tokens or private session state in Redis.
- **`getConnectionRequests`, `myConnections`:** Personalized user relationship state.

### 3. Sensitive Data Protection (`sanitizeProfileForCache`)
Before any profile object is written to Redis, `sanitizeProfileForCache()` converts Mongoose documents to plain objects and explicitly strips:
- `password` / password hashes
- `token` (auth/session token)
- `active` and `__v`

### 4. Cache Invalidation Triggers (`invalidateProfileCaches`)
Whenever profile or user data changes, `invalidateProfileCaches()` deletes `profiles:all`, `profiles:user:<username>` (plus `previousUsername` if the username changed), and all `profiles:search:*` keys. It is called in:
1. `register`
2. `uploadProfilePicture`
3. `uploadBackgroundImage`
4. `updateUserProfile`
5. `updateProfileData`
6. `deleteEducation`
7. `deleteWorkHistory`
8. `addSkills`
9. `removeSkills`

If Redis is temporarily down during a write, `invalidateProfileCaches()` logs the error and **fails open** so the MongoDB update still succeeds.

---

## Stage 7: Redis-Backed Distributed Rate Limiting

Implemented in `backend/middleware/rateLimiter.js` using **`express-rate-limit`** + **`rate-limit-redis`** backed by the existing singleton Redis client (`getRedisClient().sendCommand(...)` in `backend/utils/redisClient.js`).

### Why Redis-Backed Rate Limiting?
- **Distributed & Persistent:** Unlike default in-memory counters, Redis stores rate-limit counters outside the Node.js process, so limits survive container restarts and scale across multiple backend instances.
- **Fail-Open Resilience (`passOnStoreError: true`):** If Redis is temporarily unreachable, `express-rate-limit` allows requests through instead of failing with `500`.
- **Health Check Exemption:** `generalApiLimiter` skips `/health` so Docker's `HEALTHCHECK` never triggers rate limits.
- **CORS Header Exposure:** `backend/server.js` exposes `X-Cache`, `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, and `Retry-After` via `Access-Control-Expose-Headers`.

### Rate Limiting Policies
| Policy | Route / Scope | Limit | Window | Redis Key Prefix |
| --- | --- | --- | --- | --- |
| **Login** | `POST /login` | 5 requests | 15 minutes | `rl:login:` |
| **Registration** | `POST /register` | 5 requests | 1 hour | `rl:register:` |
| **User Search** | `GET /search-users` | 30 requests | 1 minute | `rl:user-search:` |
| **Post Creation** | `POST /upload-post` | 10 requests | 1 minute | `rl:post-create:` |
| **Comment Creation** | `POST /comment` | 20 requests | 1 minute | `rl:comment-create:` |
| **Connection Requests** | `POST /send-connection-request` | 10 requests | 1 minute | `rl:connection-request:` |
| **General API** | All other API routes (except `/health`) | 100 requests | 1 minute | `rl:general:` |

---

## Stage 8: Verification Commands

```bash
# Check container health
docker compose ps
curl http://localhost:5000/health

# Observe cache MISS then cache HIT via X-Cache header
curl -i http://localhost:5000/get-all-profiles
curl -i http://localhost:5000/get-all-profiles

# Inspect cached keys and TTL inside Redis
docker compose exec redis redis-cli KEYS "profiles:*"
docker compose exec redis redis-cli TTL "profiles:all"

# Inspect rate limit headers and Redis keys
curl -i http://localhost:5000/get-all-profiles
docker compose exec redis redis-cli KEYS "rl:*"
```
