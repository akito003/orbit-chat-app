import axios from "axios";
import toast from "react-hot-toast";
import { API_BASE_URL } from "./config.js";

export const axiosInstance = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

let authTokenGetter = null;

export const setAuthTokenGetter = (getter) => {
  authTokenGetter = getter;
};

export function handleRateLimitResponse(error, notify = toast.error) {
  if (error?.response?.status !== 429) return false;

  const serverMessage = error.response?.data?.message;
  const retryAfter = error.response?.headers?.["retry-after"];
  const message =
    typeof serverMessage === "string" && serverMessage.trim()
      ? serverMessage.trim()
      : retryAfter
      ? `Too many requests. Please wait ${retryAfter}s and try again.`
      : "Too many requests. Please slow down and try again shortly.";

  notify(message, { id: "rate-limit-toast" });
  return true;
}

axiosInstance.interceptors.request.use(async (config) => {
  if (authTokenGetter) {
    try {
      const token = await authTokenGetter();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (err) {
      console.error("Failed to retrieve Clerk token for Axios request:", err);
    }
  }
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    handleRateLimitResponse(error);
    return Promise.reject(error);
  }
);
