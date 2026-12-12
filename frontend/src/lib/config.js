export const DEFAULT_LOCAL_API_ORIGIN = "http://localhost:5001";
export const MAX_MESSAGE_TEXT_LENGTH = 4000;

export function resolveApiConfig(env = import.meta.env || {}) {
  const rawBase =
    typeof env?.VITE_API_BASE_URL === "string" ? env.VITE_API_BASE_URL.trim() : "";

  if (rawBase) {
    if (rawBase === "/" || rawBase === "/api") {
      return { apiBaseUrl: "/api", socketUrl: "/" };
    }
    const clean = rawBase.replace(/\/+$/, "");
    const socketUrl = clean.endsWith("/api") ? clean.slice(0, -4) || "/" : clean;
    const apiBaseUrl = clean.endsWith("/api") ? clean : `${clean}/api`;
    return { apiBaseUrl, socketUrl };
  }

  const isDev = env?.DEV === true || env?.MODE === "development";
  if (isDev) {
    return {
      apiBaseUrl: `${DEFAULT_LOCAL_API_ORIGIN}/api`,
      socketUrl: DEFAULT_LOCAL_API_ORIGIN,
    };
  }

  return {
    apiBaseUrl: "/api",
    socketUrl: "/",
  };
}

export const { apiBaseUrl: API_BASE_URL, socketUrl: SOCKET_URL } = resolveApiConfig();
