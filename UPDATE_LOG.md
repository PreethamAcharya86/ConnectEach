# ConnectEach — Update Log: Advanced Authentication & Session Management

## Overview
Upgraded ConnectEach from single-token MongoDB sessions (where each new login overwrote the previous device's token) to a Redis-backed, multi-device session architecture with short-lived access tokens, refresh token rotation, token reuse detection, individual session revocation, and global logout.

---

## Features Added

### 1. Refresh Token Rotation (`POST /auth/refresh`)
- **Backend:** `backend/utils/sessionManager.js` (`createSession`, `rotateRefreshToken`), `backend/controllers/authSession.js` (`refreshSession`), `backend/routes/auth_routes.js`.
- **How it works:**
  - `POST /login` now issues a short-lived `accessToken` (`15m` default TTL, `ACCESS_TOKEN_TTL_SECONDS`) and a long-lived `refreshToken` (`7d` default TTL, `REFRESH_TOKEN_TTL_SECONDS`).
  - Refresh tokens are stored in Redis only as **SHA-256 hashes** (`auth:refresh:<hash>`).
  - Calling `POST /auth/refresh` with a valid `refreshToken` invalidates the previous `accessToken`, marks the old refresh token as `"used"`, and returns a brand-new `accessToken` + `refreshToken` pair.
- **Frontend:** `frontend/src/config/index.jsx` adds an Axios response interceptor with a shared `refreshPromise` mutex so expired `401` requests automatically rotate the refresh token once and retry seamlessly.

### 2. Token Reuse Detection
- **Backend:** `rotateRefreshToken()` in `backend/utils/sessionManager.js`.
- **How it works:**
  - Rotated refresh tokens are retained briefly in Redis (`USED_REFRESH_RETENTION_SECONDS`, default `24h`) with `status: "used"`.
  - If an already-used refresh token is presented again (indicating token theft/replay), the backend **immediately revokes the entire compromised session** (`accessToken`, `refreshToken`, and `sessionId`), logs a `[Security]` warning, and returns `401` with `code: "TOKEN_REUSE_DETECTED"`.

### 3. Multiple Device Session Tracking (`GET /auth/sessions`)
- **Backend:** `getUserSessions()` in `backend/utils/sessionManager.js`, `listSessions()` in `backend/controllers/authSession.js`.
- **How it works:**
  - Each login creates an independent `sessionId` stored in `auth:session:<sessionId>` and indexed in `auth:user_sessions:<userId>` (Redis Set), recording `deviceName` (parsed from `User-Agent`), `ip`, `createdAt`, and `lastActiveAt`.
  - `findUserByToken(token)` in `backend/utils/sessionManager.js` replaces `User.findOne({ token })` across `user.js`, `posts.js`, and `team.js`, so all existing API endpoints work concurrently across multiple devices without overwriting each other.
- **Frontend:** `frontend/src/pages/profile/index.jsx` displays an **Active Device Sessions** card listing all signed-in devices with a `Current Device` badge, IP address, and last active timestamp.

### 4. Individual Session Revocation (`DELETE /auth/sessions/:sessionId` & `POST /auth/logout`)
- **Backend:** `revokeSession()` in `backend/utils/sessionManager.js`, `revokeSingleSession()` & `logoutCurrentSession()` in `backend/controllers/authSession.js`.
- **How it works:**
  - Verifies session ownership (`session.userId === callerUserId`) and deletes the target device's `accessToken`, `refreshToken`, and `sessionId` from Redis immediately.
  - `Navbar` Logout calls `POST /auth/logout` to revoke only the current device session.
- **Frontend:** Each device row in `/profile` has a **Revoke** (or **Logout** for current device) button.

### 5. Logout From All Devices (`POST /auth/logout-all`)
- **Backend:** `revokeAllSessions()` in `backend/utils/sessionManager.js`, `logoutAllDevices()` in `backend/controllers/authSession.js`.
- **How it works:**
  - Iterates all `sessionId`s in `auth:user_sessions:<userId>`, deletes every device's `accessToken`, `refreshToken`, and session record in Redis, and clears `User.token` in MongoDB.
- **Frontend:** `/profile` includes a **Logout All Devices** button that revokes all sessions and redirects to `/login`.

---

## Modified & Added Files
- **Added:** `backend/utils/sessionManager.js`, `backend/controllers/authSession.js`, `backend/routes/auth_routes.js`, `UPDATE_LOG.md`
- **Updated (Backend):** `backend/controllers/user.js`, `backend/controllers/posts.js`, `backend/controllers/team.js`, `backend/server.js`
- **Updated (Frontend):** `frontend/src/config/index.jsx`, `frontend/src/config/redux/action/authAction/index.js`, `frontend/src/component/Navbar/index.jsx`, `frontend/src/pages/profile/index.jsx`
