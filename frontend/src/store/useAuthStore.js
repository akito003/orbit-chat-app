import { create } from "zustand";
import { axiosInstance } from "../lib/axios.js";
import { SOCKET_URL } from "../lib/config.js";
import toast from "react-hot-toast";
import { io } from "socket.io-client";
import { useChatStore } from "./useChatStore.js";
import { useAiStore } from "./useAiStore.js";
import { useFriendStore } from "./useFriendStore.js";
import { useCallStore } from "./useCallStore.js";
import { useStoryStore } from "./useStoryStore.js";

export const MAX_AUTH_RETRY_ATTEMPTS = 3;

const AUTH_ERROR_CODES = new Set([
  "NO_TOKEN",
  "TOKEN_EXPIRED",
  "TOKEN_INVALID",
  "INVALID_TOKEN_PAYLOAD",
  "USER_NOT_FOUND",
  "AUTH_ERROR",
]);

const intentionalDisconnectSockets = new WeakSet();
let networkListenersAttached = false;

export function getBrowserOnlineStatus() {
  if (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
    return navigator.onLine;
  }
  return true;
}

export function isSocketAuthError(err) {
  if (!err) return false;
  if (err.data?.code && AUTH_ERROR_CODES.has(err.data.code)) {
    return true;
  }
  const message = typeof err.message === "string" ? err.message : "";
  return message.toLowerCase().includes("authentication error");
}

export const useAuthStore = create((set, get) => ({
  authUser: null,
  isUpdatingProfile: false,
  isCheckingAuth: true,
  onlineUsers: [],
  socket: null,
  getToken: null,
  isOnline: getBrowserOnlineStatus(),
  connectionStatus: "idle", // "idle" | "connecting" | "connected" | "reconnecting" | "offline" | "auth_failed"
  socketError: null,

  setGetToken: (fn) => set({ getToken: fn }),

  initNetworkListeners: () => {
    if (networkListenersAttached) return;
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
      return;
    }
    networkListenersAttached = true;

    window.addEventListener("offline", () => {
      const { authUser } = get();
      set({
        isOnline: false,
        connectionStatus: authUser ? "offline" : "idle",
      });
    });

    window.addEventListener("online", () => {
      const { authUser, socket, connectionStatus } = get();
      set({ isOnline: true });

      if (!authUser) {
        set({ connectionStatus: "idle" });
        return;
      }

      if (socket && !socket.connected && connectionStatus !== "auth_failed") {
        set({ connectionStatus: "reconnecting" });
        if (typeof socket.connect === "function") {
          socket.connect();
        }
      }
    });
  },

  syncAuthUser: async () => {
    set({ isCheckingAuth: true });
    try {
      const res = await axiosInstance.get("/auth/check");
      set({ authUser: res.data });
      await get().connectSocket();
    } catch (error) {
      console.error("Failed to sync authenticated user profile:", error);
      set({ authUser: null });
    } finally {
      set({ isCheckingAuth: false });
    }
  },

  clearAuth: () => {
    get().disconnectSocket();
    useChatStore.getState().clearTypingState();
    set({
      authUser: null,
      onlineUsers: [],
      isCheckingAuth: false,
      connectionStatus: "idle",
      socketError: null,
    });

    // Clean up private conversation and friendship stores to prevent data leakage across account switches
    useChatStore.setState({
      messages: [],
      hasMoreMessages: false,
      nextMessageCursor: null,
      isLoadingOlderMessages: false,
      users: [],
      selectedUser: null,
      replyingTo: null,
      unreadCounts: {},
      processedMessageIds: new Set(),
      typingUsers: {},
    });
    useFriendStore.getState().clearFriendState();
    useCallStore.getState().resetCallState();
    useStoryStore.getState().resetStoryState();
    useAiStore.setState({
      aiMessages: [],
    });
  },

  updateProfile: async (data) => {
    set({ isUpdatingProfile: true });
    try {
      const res = await axiosInstance.put("/auth/update-profile", data);
      set({ authUser: res.data });
      toast.success("Profile updated!");
    } catch (error) {
      toast.error(error.response?.data?.message || "Update failed");
    } finally {
      set({ isUpdatingProfile: false });
    }
  },

  connectSocket: async ({ ioClient = io, authRetryDelayMs } = {}) => {
    const { authUser, socket: existingSocket } = get();
    if (!authUser) return null;
    if (existingSocket?.connected) return existingSocket;

    get().initNetworkListeners();

    if (existingSocket) {
      intentionalDisconnectSockets.add(existingSocket);
      existingSocket.disconnect();
    }

    let authRetryCount = 0;
    let forceTokenRefresh = false;
    let countedFailureForAttempt = false;
    let authRetryTimer = null;

    const clearAuthRetryTimer = () => {
      if (authRetryTimer) {
        clearTimeout(authRetryTimer);
        authRetryTimer = null;
      }
    };

    const scheduleAuthRetry = (targetSocket) => {
      clearAuthRetryTimer();
      if (!getBrowserOnlineStatus()) {
        return;
      }
      const delayMs =
        typeof authRetryDelayMs === "number"
          ? authRetryDelayMs
          : Math.min(1000 * authRetryCount, 5000);
      authRetryTimer = setTimeout(() => {
        authRetryTimer = null;
        if (
          get().socket !== targetSocket ||
          targetSocket.connected ||
          intentionalDisconnectSockets.has(targetSocket) ||
          !get().authUser ||
          !getBrowserOnlineStatus()
        ) {
          return;
        }
        if (typeof targetSocket.connect === "function") {
          targetSocket.connect();
        }
      }, delayMs);
    };

    const online = getBrowserOnlineStatus();
    set({
      isOnline: online,
      connectionStatus: online ? "connecting" : "offline",
      socketError: null,
    });

    const socketOptions = {
      autoConnect: false,
      reconnection: true,
      withCredentials: true,
      auth: async (cb) => {
        const settle = (payload) => {
          if (typeof cb === "function") {
            cb(payload);
          }
        };

        if (get().socket !== socket || !get().authUser) {
          settle({});
          return;
        }

        const tokenGetter = get().getToken;
        if (typeof tokenGetter !== "function") {
          settle({});
          return;
        }

        const shouldSkipCache = forceTokenRefresh;
        forceTokenRefresh = false;
        countedFailureForAttempt = false;

        let token = null;
        let fetchError = null;
        try {
          token = shouldSkipCache
            ? await tokenGetter({ skipCache: true })
            : await tokenGetter();
        } catch (err) {
          fetchError = err;
          console.error("Error retrieving Clerk token for socket connection:", err);
        }

        if (get().socket !== socket || !get().authUser) {
          settle({});
          return;
        }

        if (fetchError || !token) {
          countedFailureForAttempt = true;
          forceTokenRefresh = true;

          if (!getBrowserOnlineStatus()) {
            set({ connectionStatus: "offline" });
            settle({});
            return;
          }

          authRetryCount += 1;

          if (authRetryCount > MAX_AUTH_RETRY_ATTEMPTS) {
            clearAuthRetryTimer();
            intentionalDisconnectSockets.add(socket);
            set({
              connectionStatus: "auth_failed",
              socketError: "Unable to refresh authentication token",
            });
            settle({});
            if (typeof socket.disconnect === "function") {
              socket.disconnect();
            }
            return;
          }

          set({
            connectionStatus: "reconnecting",
          });
          settle({});
          return;
        }

        settle({ token });
      },
    };

    const socket = SOCKET_URL
      ? ioClient(SOCKET_URL, socketOptions)
      : ioClient(socketOptions);

    set({ socket });

    socket.on("connect", () => {
      if (get().socket !== socket) return;
      clearAuthRetryTimer();
      authRetryCount = 0;
      forceTokenRefresh = false;
      countedFailureForAttempt = false;
      set({
        isOnline: getBrowserOnlineStatus(),
        connectionStatus: "connected",
        socketError: null,
      });
    });

    socket.on("connect_error", (err) => {
      if (get().socket !== socket) return;
      if (intentionalDisconnectSockets.has(socket)) return;

      const onlineNow = getBrowserOnlineStatus();
      const authFailure = isSocketAuthError(err) || countedFailureForAttempt;

      if (authFailure) {
        forceTokenRefresh = true;

        if (!onlineNow) {
          clearAuthRetryTimer();
          set({
            isOnline: false,
            connectionStatus: "offline",
            socketError: null,
          });
          return;
        }

        if (!countedFailureForAttempt) {
          authRetryCount += 1;
          countedFailureForAttempt = true;
        }

        if (authRetryCount > MAX_AUTH_RETRY_ATTEMPTS) {
          clearAuthRetryTimer();
          intentionalDisconnectSockets.add(socket);
          set({
            isOnline: onlineNow,
            connectionStatus: "auth_failed",
            socketError: err?.message || "Authentication failed",
          });
          if (typeof socket.disconnect === "function") {
            socket.disconnect();
          }
          return;
        }

        set({
          isOnline: onlineNow,
          connectionStatus: "reconnecting",
          socketError: err?.message || null,
        });
        scheduleAuthRetry(socket);
        return;
      }

      set({
        isOnline: onlineNow,
        connectionStatus: onlineNow ? "reconnecting" : "offline",
        socketError: null,
      });
    });

    socket.on("getOnlineUsers", (userIds) => {
      if (get().socket === socket) {
        set({ onlineUsers: userIds });
      }
    });

    socket.on("disconnect", (reason) => {
      if (get().socket !== socket) return;
      useChatStore.getState().clearTypingState();

      if (intentionalDisconnectSockets.has(socket) || reason === "io client disconnect") {
        clearAuthRetryTimer();
        return;
      }

      const onlineNow = getBrowserOnlineStatus();
      set({
        isOnline: onlineNow,
        connectionStatus: onlineNow ? "reconnecting" : "offline",
        onlineUsers: [],
      });
    });

    if (typeof socket.connect === "function") {
      socket.connect();
    }

    return socket;
  },

  disconnectSocket: () => {
    useChatStore.getState().clearTypingState();
    const socket = get().socket;
    if (socket) {
      intentionalDisconnectSockets.add(socket);
      if (typeof socket.disconnect === "function") {
        socket.disconnect();
      }
    }
    set({
      socket: null,
      connectionStatus: "idle",
      socketError: null,
    });
  },
}));
