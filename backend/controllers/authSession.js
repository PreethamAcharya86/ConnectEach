import {
  extractTokenFromRequest,
  getUserSessions,
  resolveAccessToken,
  revokeAllSessions,
  revokeSession,
  rotateRefreshToken,
} from "../utils/sessionManager.js";

/**
 * POST /auth/refresh
 * Rotates a refresh token and detects token reuse.
 */
export const refreshSession = async (req, res) => {
  try {
    const { refreshToken } = req.body || {};
    const result = await rotateRefreshToken({
      refreshToken,
      userAgent: req.headers["user-agent"],
      ip: req.ip,
    });

    if (!result.ok) {
      return res.status(result.status).json({
        ErrMsg: result.message,
        code: result.code,
      });
    }

    return res.status(200).json({
      token: result.accessToken,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      sessionId: result.sessionId,
      expiresIn: result.expiresIn,
    });
  } catch (error) {
    return res.status(500).json({ ErrMsg: error.message });
  }
};

/**
 * GET /auth/sessions
 * Returns all active device sessions for the authenticated user.
 */
export const listSessions = async (req, res) => {
  try {
    const token = extractTokenFromRequest(req);
    const resolved = await resolveAccessToken(token);
    if (!resolved) {
      return res.status(401).json({ ErrMsg: "Invalid or expired session token." });
    }

    const sessions = await getUserSessions(resolved.userId, resolved.sessionId);
    return res.status(200).json({
      currentSessionId: resolved.sessionId,
      sessions,
    });
  } catch (error) {
    return res.status(500).json({ ErrMsg: error.message });
  }
};

/**
 * DELETE /auth/sessions/:sessionId
 * Revokes an individual device session owned by the authenticated user.
 */
export const revokeSingleSession = async (req, res) => {
  try {
    const token = extractTokenFromRequest(req);
    const resolved = await resolveAccessToken(token);
    if (!resolved) {
      return res.status(401).json({ ErrMsg: "Invalid or expired session token." });
    }

    const { sessionId } = req.params;
    const revoked = await revokeSession(resolved.userId, sessionId);
    if (!revoked) {
      return res.status(404).json({ ErrMsg: "Session not found or already revoked." });
    }

    return res.status(200).json({
      message: "Session revoked successfully.",
      revokedSessionId: sessionId,
      revokedCurrent: sessionId === resolved.sessionId,
    });
  } catch (error) {
    return res.status(500).json({ ErrMsg: error.message });
  }
};

/**
 * POST /auth/logout
 * Logs out the current device session only.
 */
export const logoutCurrentSession = async (req, res) => {
  try {
    const token = extractTokenFromRequest(req);
    const resolved = await resolveAccessToken(token);
    if (resolved) {
      await revokeSession(resolved.userId, resolved.sessionId);
    }
    return res.status(200).json({ message: "Logged out of current device." });
  } catch (error) {
    return res.status(500).json({ ErrMsg: error.message });
  }
};

/**
 * POST /auth/logout-all
 * Revokes all active sessions across all devices for the authenticated user.
 */
export const logoutAllDevices = async (req, res) => {
  try {
    const token = extractTokenFromRequest(req);
    const resolved = await resolveAccessToken(token);
    if (!resolved) {
      return res.status(401).json({ ErrMsg: "Invalid or expired session token." });
    }

    const revokedCount = await revokeAllSessions(resolved.userId);
    return res.status(200).json({
      message: "Logged out from all devices.",
      revokedCount,
    });
  } catch (error) {
    return res.status(500).json({ ErrMsg: error.message });
  }
};
