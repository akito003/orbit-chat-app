export const MAX_MESSAGE_TEXT_LENGTH = 4000;

export function resolveApiConfig(env = import.meta.env || {}) {
  const rawBase =
    typeof env?.VITE_API_BASE_URL === "string" ? env.VITE_API_BASE_URL.trim() : "";

  if (!rawBase || rawBase === "/" || rawBase === "/api") {
    return {
      baseUrl: "",
      apiBaseUrl: "/api",
      socketUrl: undefined,
    };
  }

  const clean = rawBase.replace(/\/+$/, "");
  const socketUrl = clean.endsWith("/api") ? clean.slice(0, -4) || undefined : clean;
  const apiBaseUrl = clean.endsWith("/api") ? clean : `${clean}/api`;

  return {
    baseUrl: socketUrl || "",
    apiBaseUrl,
    socketUrl,
  };
}

export const {
  baseUrl: SHARED_API_BASE_URL,
  apiBaseUrl: API_BASE_URL,
  socketUrl: SOCKET_URL,
} = resolveApiConfig();
