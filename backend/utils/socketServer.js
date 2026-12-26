import { Server } from "socket.io";
import { findUserByToken } from "./sessionManager.js";
import {
  getPresenceForUsers,
  markUserOffline,
  markUserOnline,
} from "./presenceManager.js";

let io = null;

/**
 * Initializes Socket.IO on the HTTP server with token authentication and Redis presence.
 */
export function initSocketServer(httpServer, corsOrigin) {
  const origin = corsOrigin
    ? corsOrigin.split(",").map((o) => o.trim())
    : "*";

  io = new Server(httpServer, {
    cors: {
      origin,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.query?.token ||
        "";

      if (!token) {
        return next(new Error("Authentication token required"));
      }

      const user = await findUserByToken(token);
      if (!user) {
        return next(new Error("Invalid or expired session token"));
      }

      socket.user = {
        _id: String(user._id),
        name: user.name,
        username: user.username,
        profilePicture: user.profilePicture,
      };
      return next();
    } catch (err) {
      return next(new Error("Socket authentication failed"));
    }
  });

  io.on("connection", async (socket) => {
    const userId = socket.user._id;
    socket.join(`user:${userId}`);

    const { isFirstConnection, lastSeen } = await markUserOnline(userId, socket.id);
    if (isFirstConnection) {
      io.emit("presence:update", { userId, online: true, lastSeen });
    }

    socket.on("presence:query", async (payload, callback) => {
      const userIds = Array.isArray(payload?.userIds) ? payload.userIds : [];
      const presence = await getPresenceForUsers(userIds);
      if (typeof callback === "function") {
        callback({ presence });
      }
    });

    socket.on("team:join", ({ teamId } = {}) => {
      if (teamId) {
        socket.join(`team:${String(teamId)}`);
      }
    });

    socket.on("team:leave", ({ teamId } = {}) => {
      if (teamId) {
        socket.leave(`team:${String(teamId)}`);
      }
    });

    socket.on("team:typing", ({ teamId, isTyping } = {}) => {
      if (!teamId) return;
      socket.to(`team:${String(teamId)}`).emit("team:typing", {
        teamId: String(teamId),
        userId,
        name: socket.user.name,
        isTyping: Boolean(isTyping),
      });
    });

    socket.on("disconnect", async () => {
      const { wentOffline, lastSeen: offlineAt } = await markUserOffline(userId, socket.id);
      if (wentOffline) {
        io.emit("presence:update", {
          userId,
          online: false,
          lastSeen: offlineAt,
        });
      }
    });
  });

  return io;
}

export function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(`user:${String(userId)}`).emit(event, payload);
}

export function emitToTeam(teamId, event, payload) {
  if (!io || !teamId) return;
  io.to(`team:${String(teamId)}`).emit(event, payload);
}

export async function closeSocketServer() {
  if (!io) return;
  await new Promise((resolve) => {
    io.close(() => resolve());
  });
  io = null;
}
