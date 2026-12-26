import axios from "axios";

const isServer = typeof window === "undefined";

export const BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

const SERVER_API_URL = process.env.INTERNAL_API_URL || BASE_URL;

const clientServer = axios.create({
  baseURL: isServer ? SERVER_API_URL : BASE_URL,
});

let refreshPromise = null;

function clearStoredSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("token");
  localStorage.removeItem("refreshToken");
  localStorage.removeItem("sessionId");
}

if (!isServer) {
  clientServer.interceptors.response.use(
    (response) => response,
    async (error) => {
      const originalRequest = error?.config;
      const status = error?.response?.status;
      const url = originalRequest?.url || "";

      const isAuthEndpoint =
        url.includes("/login") ||
        url.includes("/register") ||
        url.includes("/auth/refresh");

      const errBody = error?.response?.data;
      const errText = String(errBody?.ErrMsg || errBody?.message || errBody?.msg || "");
      const isTokenExpired404 =
        status === 404 &&
        /user not found/i.test(errText) &&
        Boolean(
          originalRequest?.params?.token ||
          originalRequest?.headers?.Authorization ||
          (typeof originalRequest?.data === "string" && originalRequest.data.includes("token")) ||
          (typeof FormData !== "undefined" && originalRequest?.data instanceof FormData && originalRequest.data.has("token"))
        );

      if (
        (status === 401 || isTokenExpired404) &&
        originalRequest &&
        !originalRequest._retry &&
        !isAuthEndpoint
      ) {
        const storedRefreshToken = localStorage.getItem("refreshToken");
        if (!storedRefreshToken) {
          return Promise.reject(error);
        }

        originalRequest._retry = true;

        try {
          if (!refreshPromise) {
            refreshPromise = axios
              .post(`${BASE_URL}/auth/refresh`, {
                refreshToken: storedRefreshToken,
              })
              .then((res) => {
                const { accessToken, refreshToken, sessionId } = res.data;
                if (accessToken) localStorage.setItem("token", accessToken);
                if (refreshToken) localStorage.setItem("refreshToken", refreshToken);
                if (sessionId) localStorage.setItem("sessionId", sessionId);
                return accessToken;
              })
              .finally(() => {
                refreshPromise = null;
              });
          }

          const newAccessToken = await refreshPromise;
          if (newAccessToken) {
            if (originalRequest.headers) {
              originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
            }
            if (originalRequest.params && originalRequest.params.token) {
              originalRequest.params.token = newAccessToken;
            }
            if (typeof FormData !== "undefined" && originalRequest.data instanceof FormData && originalRequest.data.has("token")) {
              originalRequest.data.set("token", newAccessToken);
            } else if (originalRequest.data && typeof originalRequest.data === "string") {
              try {
                const parsed = JSON.parse(originalRequest.data);
                if (parsed && parsed.token) {
                  parsed.token = newAccessToken;
                  originalRequest.data = JSON.stringify(parsed);
                }
              } catch {
                // Ignore non-JSON payloads
              }
            }
            return clientServer(originalRequest);
          }
        } catch (refreshError) {
          clearStoredSession();
          if (window.location.pathname !== "/login") {
            window.location.href = "/login";
          }
          return Promise.reject(refreshError);
        }
      }

      return Promise.reject(error);
    }
  );
}

export default clientServer;
