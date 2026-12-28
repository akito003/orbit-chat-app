export const RATE_LIMITS = {
  AI_CHAT_MINUTE: {
    windowMs: 60 * 1000,
    max: 10,
    message: "Too many AI requests. Please wait a minute before trying again.",
  },
  AI_CHAT_DAY: {
    windowMs: 24 * 60 * 60 * 1000,
    max: 100,
    message: "Daily AI chat limit reached. Please try again tomorrow.",
  },
  MEDIA_SIGNATURE: {
    windowMs: 60 * 1000,
    max: 20,
    message: "Too many media upload requests. Please slow down.",
  },
  FRIEND_REQUEST: {
    windowMs: 60 * 60 * 1000,
    max: 20,
    message: "Too many friend requests sent. Please try again later.",
  },
  SEND_MESSAGE: {
    windowMs: 60 * 1000,
    max: 60,
    message: "You are sending messages too quickly. Please slow down.",
  },
  DELETE_MESSAGE: {
    windowMs: 60 * 1000,
    max: 30,
    message: "Too many delete requests. Please slow down.",
  },
  UPDATE_PROFILE: {
    windowMs: 10 * 60 * 1000,
    max: 5,
    message: "Too many profile updates. Please try again later.",
  },
  MIGRATE_LOGIN: {
    windowMs: 15 * 60 * 1000,
    max: 10,
    ipMax: 30,
    message: "Too many login attempts. Please try again later.",
  },
  ICE_SERVERS: {
    windowMs: 60 * 1000,
    max: 10,
    message: "Too many ICE server requests. Please wait a minute and try again.",
  },
  UPDATE_STATUS: {
    windowMs: 60 * 60 * 1000,
    max: 20,
    message: "Too many status updates. Please try again later.",
  },
  STORY_CREATE: {
    windowMs: 60 * 60 * 1000,
    max: 30,
    message: "Too many story creation attempts. Please try again later.",
  },
  STORY_READ: {
    windowMs: 60 * 1000,
    max: 120,
    message: "Too many story requests. Please slow down.",
  },
  STORY_VIEW: {
    windowMs: 60 * 1000,
    max: 120,
    message: "Too many story view requests. Please slow down.",
  },
  STORY_DELETE: {
    windowMs: 60 * 1000,
    max: 30,
    message: "Too many story delete requests. Please slow down.",
  },
};
