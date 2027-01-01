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


---

## Real-Time Presence, Team Chat & Live Notifications (Redis + Socket.IO)

### 1. Real-Time User Presence (Redis + Socket.IO)
- **Backend:** `backend/utils/presenceManager.js` & `backend/utils/socketServer.js`.
- **How it works:**
  - Socket.IO authenticates every WebSocket connection via `findUserByToken(token)` and joins the user to a personal room (`user:<userId>`).
  - Redis tracks active socket IDs per user (`presence:sockets:<userId>`), the global online set (`presence:online`), and `lastSeen` timestamps (`presence:last_seen:<userId>` with 30-day TTL).
  - Supports multiple tabs/devices per user: a user only transitions to offline when their **last** socket disconnects, broadcasting `presence:update` (`{ userId, online, lastSeen }`) in real time.
- **Frontend:** `frontend/src/context/SocketContext.jsx` maintains `presenceMap` and `queryPresence(userIds)`. Online/offline status dots and `Last seen` timestamps are rendered in Team Details (`frontend/src/pages/team/[teamId].jsx`) and My Connections (`frontend/src/pages/myConnections/index.jsx`).

### 2. Real-Time Team Chat, Typing Indicators & Team Activity
- **Backend:** `backend/controllers/team.js` & `backend/utils/socketServer.js`.
- **How it works:**
  - Team members join `team:<teamId>` rooms via `team:join` and leave via `team:leave`.
  - `postChat` emits `team:new_message` (populated message) and `team:activity` so chat updates live without refreshing the page.
  - `deleteChat`, `addTeamMembers`, `removeTeamMember`, and `deleteTeam` emit `team:message_deleted`, `team:members_updated`, `team:activity`, and `team:deleted`.
  - `team:typing` relays typing status (`isTyping: true/false`) to other members in the team room.
- **Frontend:** `frontend/src/config/redux/reducer/teamReducer/index.js` (`appendTeamMessage`, `removeTeamMessage`) and `frontend/src/pages/team/[teamId].jsx` render live messages, typing indicators (`"<Name> is typing..."` with 2s debounce), and team activity pills.

### 3. Live Connection Request Notifications & Unified Global Banner
- **Backend:** `backend/controllers/user.js` (`sendConnectionRequest`, `acceptConnectionRequest`).
- **How it works:**
  - Sending or accepting a connection request emits `connection:request_received` / `connection:request_accepted` and `notification:new` directly to the recipient's `user:<userId>` room.
- **Frontend:**
  - `frontend/src/context/SocketContext.jsx` listens for `connection:request_received`, `connection:request_accepted`, and `notification:new`, automatically refreshing connection state in Redux and pushing live toast notifications.
  - `frontend/src/layout/DashBoardLayout/index.jsx` optimizes the previous 3 overlapping `fixed top-5` message divs into a **unified, stacked Toast & Notification shower** supporting errors, successes, and clickable real-time notifications.


---

## Transactional Email Notifications (Brevo + Redis) & Stability Fixes

### 1. Brevo Email Service (`backend/utils/emailService.js`)
- **Configuration:** Added `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`, and `FRONTEND_URL` to `backend/.env` and documented them in `.env.example`.
- **Connection Request Email (`sendConnectionRequestEmail`):** Triggered non-blockingly from `POST /send-connection-request` (`backend/controllers/user.js`), sending a professional HTML/text email to the recipient with a direct link to `/myConnections`.
- **First Daily Team Chat Email (`sendDailyTeamMessageEmailIfFirst`):** Triggered non-blockingly from `POST /post-chat` (`backend/controllers/team.js`). Uses an atomic Redis `SET email:team_daily:<teamId>:<YYYY-MM-DD> "1" NX EX <secondsUntilMidnight>` lock so only the first message of the day in a team emails the other team members and team creator.

### 2. Stability & UX Fixes
- **Seamless Token Refresh on 404 (`frontend/src/config/index.jsx`):** Extended the Axios interceptor to also trigger `/auth/refresh` on token-related `404` responses (including `FormData` retries).
- **Rate Limit Redirect Fix (`frontend/src/config/redux/action/authAction/index.js`):** Prevented `getAboutUser` from dispatching `setTokenIsNotThere()` on `429` or `5xx` responses so hitting rate limits no longer redirects users to `/login`.
- **Null-Safety Guards (`viewProfilePage/[username].jsx`, `discover/index.jsx`, `myConnections/index.jsx`, `team/[teamId].jsx`):** Guarded against null/unpopulated `userId` or `connectionId` references in connection lists, posts, and the Add Member modal.
- **Redis Pattern Invalidation Fix (`backend/utils/cache.js`):** Handled `redis` v5 `scanIterator` array batches in `invalidateCacheByPattern`.
