import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { useDispatch, useSelector } from "react-redux";
import { BASE_URL } from "@/config";
import { getConnectionRequest, getMyConnections } from "@/config/redux/action/authAction";

const SocketContext = createContext({
  socket: null,
  connected: false,
  presenceMap: {},
  queryPresence: () => {},
  notifications: [],
  dismissNotification: () => {},
  pushNotification: () => {},
});

export function SocketProvider({ children }) {
  const dispatch = useDispatch();
  const authState = useSelector((state) => state.auth);
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [presenceMap, setPresenceMap] = useState({});
  const [notifications, setNotifications] = useState([]);
  const socketRef = useRef(null);

  const dismissNotification = useCallback((id) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const pushNotification = useCallback((notif) => {
    const id = notif.id || `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry = {
      id,
      type: notif.type || "info",
      title: notif.title || "Notification",
      message: notif.message || "",
      href: notif.href || null,
      createdAt: new Date().toISOString(),
    };
    setNotifications((prev) => [entry, ...prev].slice(0, 5));
    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, 5500);
  }, []);

  const queryPresence = useCallback((userIds) => {
    const sock = socketRef.current;
    if (!sock || !sock.connected || !Array.isArray(userIds) || userIds.length === 0) {
      return;
    }
    sock.emit("presence:query", { userIds }, (res) => {
      if (res?.presence) {
        setPresenceMap((prev) => ({ ...prev, ...res.presence }));
      }
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const token = localStorage.getItem("token");

    if (!token) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        setSocket(null);
        setConnected(false);
      }
      return;
    }

    const sock = io(BASE_URL, {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnectionAttempts: 10,
      reconnectionDelay: 1500,
    });

    socketRef.current = sock;
    setSocket(sock);

    sock.on("connect", () => {
      setConnected(true);
    });

    sock.on("disconnect", () => {
      setConnected(false);
    });

    sock.on("presence:update", ({ userId, online, lastSeen }) => {
      if (!userId) return;
      setPresenceMap((prev) => ({
        ...prev,
        [String(userId)]: { online: Boolean(online), lastSeen: lastSeen || null },
      }));
    });

    sock.on("notification:new", (payload) => {
      if (payload?.message) {
        pushNotification(payload);
      }
    });

    sock.on("connection:request_received", () => {
      const currentToken = localStorage.getItem("token");
      if (currentToken) {
        dispatch(getMyConnections({ token: currentToken }));
      }
    });

    sock.on("connection:request_accepted", () => {
      const currentToken = localStorage.getItem("token");
      if (currentToken) {
        dispatch(getMyConnections({ token: currentToken }));
        dispatch(getConnectionRequest({ token: currentToken }));
      }
    });

    return () => {
      sock.disconnect();
      socketRef.current = null;
      setSocket(null);
      setConnected(false);
    };
  }, [authState?.isTokenThere, authState?.logedIn, dispatch, pushNotification]);

  return (
    <SocketContext.Provider
      value={{
        socket,
        connected,
        presenceMap,
        queryPresence,
        notifications,
        dismissNotification,
        pushNotification,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}
