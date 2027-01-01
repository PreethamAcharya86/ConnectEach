# ConnectEach — End-to-End Tech Stack, Architecture & Update Log

This document is the unified technical reference and changelog for **ConnectEach**, covering the full technology stack (why each technology is used and where it is applied) along with every implementation stage from Dockerization and Redis caching to Real-Time Socket.IO, Brevo Emails, and the Python FastAPI RAG foundation.

---

## End-to-End Tech Stack & Why Each Technology Is Used

| Layer | Technology | Application in ConnectEach | Why It Was Used |
| --- | --- | --- | --- |
| **Frontend** | **Next.js 15 (Pages Router)** + **React 19** | `frontend/src/pages/*` (`dashboard`, `discover`, `profile`, `teams`, `myConnections`, `team/[teamId]`, `viewProfilePage/[username]`) | Combines client-side interactivity with Server-Side Rendering (`getServerSideProps`) and `output: "standalone"` for minimal production Docker images. |
| **State & HTTP** | **Redux Toolkit** + **Axios** | `frontend/src/config/index.jsx` & `frontend/src/config/redux/*` | Centralizes async state, switches between `NEXT_PUBLIC_API_URL` (browser) and `INTERNAL_API_URL` (SSR inside Docker), and handles automatic token refresh on expired sessions. |
| **Styling** | **Tailwind CSS v4** | `frontend/src/**/*` | Rapid, consistent responsive UI styling without heavy CSS maintenance. |
| **Main Backend** | **Node.js 22 (ESM)** + **Express.js 4** | `backend/server.js`, `routes/*`, `controllers/*` | Fast REST API server for authentication, authorization, profiles, posts, teams, connections, and media uploads. |
| **Primary Database** | **MongoDB Atlas** + **Mongoose 8** | `backend/models/*` (`users`, `profiles`, `posts`, `comments`, `teams`, `connectionrequests`) | Flexible document model for nested arrays (`skills`, `education`, `pastWork`, `teams.chat[]`) with cloud persistence via `ATLASDB_URL` (active primary DB: `test`). |
| **In-Memory Store** | **Redis 7 (Alpine)** + **`redis` client** | `backend/utils/redisClient.js`, `cache.js`, `profileCache.js`, `sessionManager.js`, `presenceManager.js` | Sub-millisecond caching, distributed rate-limit counters, multi-device refresh-token sessions, real-time presence tracking, and daily email deduplication locks. |
| **Rate Limiting** | **express-rate-limit** + **rate-limit-redis** | `backend/middleware/rateLimiter.js` | Distributed, persistent rate limiting across endpoints (login, register, search, posts, comments, connections, general API) with fail-open resilience. |
| **Real-Time** | **Socket.IO** (`socket.io` + `socket.io-client`) | `backend/utils/socketServer.js`, `frontend/src/context/SocketContext.jsx` | Bi-directional WebSockets for live team chat, typing indicators, team activity updates, online/offline presence, and real-time connection notifications. |
| **Transactional Email** | **Brevo v3 SMTP API** | `backend/utils/emailService.js` | Reliable REST-based transactional email delivery for connection requests and first-of-day team chat alerts. |
| **Media & PDFs** | **Multer**, **Sharp**, **PDFKit** | `backend/controllers/user.js` & `uploads/` | File upload handling, native image processing, and dynamic PDF resume generation (`/download-resume`). |
| **AI / RAG Service** | **Python 3.13** + **FastAPI** + **Pydantic v2** | `ai-services/app/*` | Dedicated microservice for the Retrieval-Augmented Generation (RAG) pipeline, embeddings, semantic retrieval, and LLM orchestration. |
| **Vector & AI Storage** | **PyMongo 4 (Sync & `AsyncMongoClient`)** + **MongoDB Atlas Vector Search** | `ai-services/app/db/*`, `ai-services/scripts/setup_knowledge_chunks.py` | Direct, Mongoose-independent access to `knowledge_chunks` in the primary Atlas database with strict JSON Schema validation and future vector search. |
| **LLM Inference** | **Groq AI API** | `backend/routes/ai_routes.js` & `ai-services/` | Ultra-low-latency LLM inference for bio polishing, post/profile summarization, and upcoming RAG answer generation. |
| **Containers** | **Docker** & **Docker Compose** | `docker-compose.yml`, `*/Dockerfile` | Reproducible multi-service orchestration on `connecteach-network` with health checks, non-root users, and persistent volumes. |

---

## Stage 1: Dockerization & Service Networking

1. **Multi-Stage Next.js Build (`frontend/Dockerfile`)**
   - **`deps` stage:** Installs dependencies with `npm ci`.
   - **`builder` stage:** Bakes `NEXT_PUBLIC_API_URL` into the client bundle and builds Next.js `output: "standalone"`.
   - **`runner` stage:** Minimal `node:22-alpine` image running as non-root `nextjs` user.
2. **Backend Image (`backend/Dockerfile`)**
   - Uses `node:22-slim` (Debian/glibc) so native C++ addons (**Sharp**, **Bcrypt**) run reliably.
   - Runs as non-root `node` user with writable `/app/uploads` and `/health` `HEALTHCHECK`.
3. **Docker Compose (`docker-compose.yml`)**
   - Orchestrates `redis`, `backend`, and `frontend` on `connecteach-network`.
   - **Redis Security:** Port `6379` is exposed **only** inside `connecteach-network` (not published to host ports).
   - **Atlas Integration:** `backend` loads `ATLASDB_URL`, `GROQ_API_KEY`, and `BREVO_*` from `backend/.env`.

---

## Stage 2: Redis Connection, Caching & Cache Invalidation

1. **Connection Manager (`backend/utils/redisClient.js`)**
   - Configures singleton `redis` client via `REDIS_URL` (or `REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD`) with reconnect backoff, fail-open error handling, `pingRedis()` for `/health`, and graceful `disconnectRedis()` on `SIGINT`/`SIGTERM`.
2. **Reusable Cache Utility (`backend/utils/cache.js`)**
   - Provides `getCache`, `setCache` (configurable TTL), `invalidateCache`, `invalidateCacheByPattern` (non-blocking `SCAN` via `scanIterator`), and `getOrSetCache`.
3. **Safe Profile Caching & Invalidation (`backend/utils/profileCache.js`, `backend/controllers/user.js`)**
   - **Cached endpoints** (with `X-Cache: HIT/MISS`):
     - `GET /get-all-profiles` → `profiles:all` (`120s` TTL)
     - `GET /getUserProfile?username=...` → `profiles:user:<username>` (`180s` TTL)
     - `GET /search-users?userData=...` → `profiles:search:<query>` (`60s` TTL)
   - **Sensitive Data Protection (`sanitizeProfileForCache`):** Strips `password`, `token`, `active`, and `__v` before caching.
   - **Intentionally Uncached:** `register`, `login`, `getUserAndProfile` (`?token=...`), `getConnectionRequests`, and `myConnections`.
   - **Invalidation (`invalidateProfileCaches`):** Triggered on `register`, `uploadProfilePicture`, `uploadBackgroundImage`, `updateUserProfile`, `updateProfileData`, `deleteEducation`, `deleteWorkHistory`, `addSkills`, and `removeSkills`.

---

## Stage 3: Redis-Backed Distributed Rate Limiting

Implemented in `backend/middleware/rateLimiter.js` using `express-rate-limit` + `rate-limit-redis` with `passOnStoreError: true`:

| Policy | Route / Scope | Limit | Window | Redis Key Prefix |
| --- | --- | --- | --- | --- |
| **Login** | `POST /login` | 5 requests | 15 minutes | `rl:login:` |
| **Registration** | `POST /register` | 5 requests | 1 hour | `rl:register:` |
| **User Search** | `GET /search-users` | 30 requests | 1 minute | `rl:user-search:` |
| **Post Creation** | `POST /upload-post` | 10 requests | 1 minute | `rl:post-create:` |
| **Comment Creation** | `POST /comment` | 20 requests | 1 minute | `rl:comment-create:` |
| **Connection Requests** | `POST /send-connection-request` | 10 requests | 1 minute | `rl:connection-request:` |
| **General API** | All other routes (skips `/health`) | 100 requests | 1 minute | `rl:general:` |

`backend/server.js` exposes `X-Cache`, `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, and `Retry-After` via CORS `exposedHeaders`.

---

## Stage 4: Advanced Authentication & Multi-Device Session Management

Upgraded from single-token MongoDB sessions to Redis-backed multi-device sessions (`backend/utils/sessionManager.js`, `backend/controllers/authSession.js`, `backend/routes/auth_routes.js`):

1. **Refresh Token Rotation (`POST /auth/refresh`):** `POST /login` issues a short-lived `accessToken` (`15m`) and a `refreshToken` (`7d`, stored as a SHA-256 hash). Refreshing invalidates the old `accessToken`, marks the old `refreshToken` as `"used"`, and issues a new pair. Frontend `frontend/src/config/index.jsx` auto-rotates via a `refreshPromise` mutex on `401` or token-expired `404` responses.
2. **Token Reuse Detection:** Replaying a `"used"` refresh token returns `401 TOKEN_REUSE_DETECTED` and immediately revokes the entire compromised session.
3. **Multiple Device Session Tracking (`GET /auth/sessions`):** Tracks `sessionId`, `deviceName`, `ip`, `createdAt`, and `lastActiveAt` per device; `findUserByToken(token)` replaces `User.findOne({ token })` across `user.js`, `posts.js`, and `team.js`. Rendered in `/profile`.
4. **Individual Session Revocation (`DELETE /auth/sessions/:sessionId`, `POST /auth/logout`):** Verifies session ownership and revokes a single device immediately.
5. **Logout From All Devices (`POST /auth/logout-all`):** Revokes all active sessions for the user across all devices.

---

## Stage 5: Real-Time Presence, Team Chat & Live Notifications (Redis + Socket.IO)

1. **User Presence (`backend/utils/presenceManager.js`, `backend/utils/socketServer.js`):**
   - Authenticates WebSockets via `findUserByToken(token)` and joins `user:<userId>`.
   - Tracks active sockets (`presence:sockets:<userId>`), online set (`presence:online`), and `lastSeen` (`presence:last_seen:<userId>`).
   - Broadcasts `presence:update` only when the first socket connects or the last socket disconnects.
2. **Real-Time Team Chat & Activity (`backend/controllers/team.js`, `frontend/src/pages/team/[teamId].jsx`):**
   - Emits `team:new_message`, `team:message_deleted`, `team:members_updated`, `team:activity`, `team:deleted`, and `team:typing` inside `team:<teamId>` rooms.
3. **Live Connection Notifications & Unified Global Banner (`frontend/src/context/SocketContext.jsx`, `frontend/src/layout/DashBoardLayout/index.jsx`):**
   - Emits `connection:request_received`, `connection:request_accepted`, and `notification:new` to `user:<userId>`.
   - Consolidated the 3 overlapping Redux message banners into one stacked Toast & Notification shower.

---

## Stage 6: Transactional Email Notifications (Brevo + Redis) & Stability Fixes

1. **Brevo Email Service (`backend/utils/emailService.js`):**
   - Configured `BREVO_API_KEY`, `BREVO_SENDER_EMAIL=updates.connecteach@gmail.com`, `BREVO_SENDER_NAME=ConnectEach`, and `FRONTEND_URL`.
   - **Connection Request Email:** Sent non-blockingly from `POST /send-connection-request` with a link to `/myConnections`.
   - **First Daily Team Chat Email:** Sent non-blockingly from `POST /post-chat` using an atomic Redis `SET email:team_daily:<teamId>:<YYYY-MM-DD> "1" NX EX <secondsUntilMidnight>` lock so only the first message of the day emails team members.
2. **Frontend Stability Fixes:**
   - Prevented `getAboutUser` from clearing tokens on `429` / `5xx` errors (`authAction/index.js`).
   - Added null-safety guards for unpopulated `userId`/`connectionId` references in `viewProfilePage/[username].jsx`, `discover/index.jsx`, `myConnections/index.jsx`, and `team/[teamId].jsx`.

---

## Stage 7: Python + FastAPI `ai-services` & MongoDB Atlas RAG Foundation

1. **FastAPI Microservice (`ai-services/`):**
   - Industry-standard structure: `app/main.py` (lifespan + CORS), `app/core/config.py` (`pydantic-settings`), `app/core/logging.py`, `app/api/v1/health.py`, `app/api/v1/rag.py`, `app/services/` (`embeddings.py`, `retriever.py`, `llm.py`), `Dockerfile`, `requirements.txt`, `pyproject.toml`, and `tests/`.
   - Uses PyMongo's native `AsyncMongoClient` (`app/db/mongodb.py`) connected to the same MongoDB Atlas cluster (`test` database) used by Express.
2. **`knowledge_chunks` Collection (`test.knowledge_chunks`):**
   - **Pydantic Data Contract (`app/schemas/knowledge_chunk.py`):** Enforces `accessScope` (`team` requires `teamId`; `private` requires `ownerUserId` and forbids `teamId`), `sourceType` (`chat_message`, `post`, `comment`, `profile`, `document`), nullable embedding fields until model selection, and `chunkIndex < chunkCount`.
   - **Repository (`app/db/knowledge_chunks_repo.py`):** Idempotent `upsert_chunk`, `deactivate_stale_chunks`, `delete_by_source`, and scoped queries.
   - **Idempotent Atlas Setup (`scripts/setup_knowledge_chunks.py`):** Created `knowledge_chunks` in Atlas `test` DB with `strict` `$jsonSchema` validation and 5 normal indexes (`idx_source_lookup`, `idx_source_version`, `idx_team_scope`, `idx_private_scope`, `uq_chunk_identity`).
   - **Atlas Vector Search Template (`app/db/atlas_vector_index_template.json`):** Ready to deploy once the embedding model and vector dimensions are finalized.
   - **Tests:** `pytest -v` in `ai-services/` passes all 5 tests (`test_health.py` + `test_knowledge_chunks.py`).
