import {
  computeAvatarDimensions,
  exportCanvasDataUrl,
  getDecodedDataUrlBytes,
} from "./avatarResize.js";

export const STORY_IMAGE_MAX_SIDE_PX = 1080;
export const STORY_IMAGE_QUALITY = 0.85;
export const STORY_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const STORY_VIDEO_MAX_BYTES = 20 * 1024 * 1024;
export const STORY_VIDEO_MAX_DURATION_SECONDS = 15;
export const STORY_VIDEO_ALLOWED_TYPES = ["video/mp4", "video/webm"];
export const STORY_TEXT_MAX_LENGTH = 200;
export const STORY_CAPTION_MAX_LENGTH = 100;

export const STORY_BACKGROUNDS = [
  {
    id: "eclipse",
    label: "Eclipse",
    style: {
      background:
        "linear-gradient(145deg, #2a0d22 0%, #241046 52%, #3a2308 100%)",
    },
  },
  {
    id: "violet",
    label: "Violet",
    style: {
      background:
        "linear-gradient(160deg, #1b1136 0%, #4c1d95 60%, #100e18 100%)",
    },
  },
  {
    id: "crimson",
    label: "Rose",
    style: {
      background:
        "linear-gradient(155deg, #2a0b19 0%, #6b1433 55%, #160c1f 100%)",
    },
  },
  {
    id: "midnight",
    label: "Midnight",
    style: {
      background:
        "linear-gradient(160deg, #07060b 0%, #18132e 55%, #100e18 100%)",
    },
  },
  {
    id: "corona",
    label: "Corona",
    style: {
      background:
        "linear-gradient(155deg, #2b1a07 0%, #6e3d0a 52%, #1b1026 100%)",
    },
  },
];

const STORY_BG_MAP = new Map(STORY_BACKGROUNDS.map((b) => [b.id, b]));

export function getStoryBackgroundStyle(backgroundId) {
  return (STORY_BG_MAP.get(backgroundId) || STORY_BACKGROUNDS[0]).style;
}

export function dataUrlToBlob(dataUrl) {
  if (typeof dataUrl !== "string") {
    throw new Error("Invalid data URL.");
  }
  const [header, base64] = dataUrl.split(",");
  if (!header || !base64) {
    throw new Error("Malformed data URL.");
  }
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mimeType = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function defaultLoadImage(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({
        element: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read that image file. Please try another photo."));
    };
    img.src = objectUrl;
  });
}

function defaultCreateCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Validates, resizes (max 1080px longest side), and compresses a story photo to
 * WebP at quality 0.85 (JPEG fallback), reusing the avatar resize helpers.
 */
export async function compressStoryImage(
  file,
  {
    maxSide = STORY_IMAGE_MAX_SIDE_PX,
    quality = STORY_IMAGE_QUALITY,
    maxBytes = STORY_IMAGE_MAX_BYTES,
    _loadImage = defaultLoadImage,
    _createCanvas = defaultCreateCanvas,
  } = {}
) {
  if (!file) {
    throw new Error("Please select an image file.");
  }
  if (typeof file.type !== "string" || !file.type.startsWith("image/")) {
    throw new Error("Please choose a valid photo (PNG, JPEG, or WebP).");
  }

  const loaded = await _loadImage(file);
  const { width, height } = computeAvatarDimensions(
    loaded.width,
    loaded.height,
    maxSide
  );

  const canvas = _createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to prepare image canvas.");
  }
  ctx.drawImage(loaded.element, 0, 0, width, height);

  const { dataUrl, mimeType } = exportCanvasDataUrl(canvas, { quality });
  const bytes = getDecodedDataUrlBytes(dataUrl);
  if (bytes > maxBytes) {
    throw new Error("Compressed photo exceeds the 10 MB limit. Please pick a smaller image.");
  }

  const blob = dataUrlToBlob(dataUrl);
  const ext = mimeType === "image/webp" ? "webp" : "jpg";
  const uploadFile =
    typeof File === "function"
      ? new File([blob], `story.${ext}`, { type: mimeType })
      : blob;

  return { file: uploadFile, dataUrl, mimeType, width, height, bytes };
}

/**
 * Validates a story video file's MIME type, byte size, and duration.
 */
export function validateStoryVideoFile(
  file,
  { durationSeconds = null } = {}
) {
  if (!file) {
    return { valid: false, error: "Please select a video file." };
  }

  const mime = typeof file.type === "string" ? file.type.toLowerCase() : "";
  if (!STORY_VIDEO_ALLOWED_TYPES.includes(mime)) {
    return {
      valid: false,
      error: "Only MP4 and WebM videos are supported for stories.",
    };
  }

  const size = Number(file.size || 0);
  if (!Number.isFinite(size) || size <= 0) {
    return { valid: false, error: "The selected video file is empty." };
  }
  if (size > STORY_VIDEO_MAX_BYTES) {
    return {
      valid: false,
      error: "Story videos must be 20 MB or smaller.",
    };
  }

  if (durationSeconds !== null) {
    const dur = Number(durationSeconds);
    if (!Number.isFinite(dur) || dur <= 0) {
      return {
        valid: false,
        error: "Could not read video duration. Please try another clip.",
      };
    }
    if (dur > STORY_VIDEO_MAX_DURATION_SECONDS) {
      return {
        valid: false,
        error: `Story videos must be ${STORY_VIDEO_MAX_DURATION_SECONDS} seconds or shorter.`,
      };
    }
  }

  return { valid: true, error: null };
}

/**
 * Reads a video file's duration from HTMLVideoElement metadata.
 */
export function readVideoDuration(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";

    const cleanup = () => {
      video.removeAttribute("src");
      video.load?.();
      URL.revokeObjectURL(objectUrl);
    };

    video.onloadedmetadata = () => {
      const duration = video.duration;
      cleanup();
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error("Could not read video duration. Please try another clip."));
        return;
      }
      resolve(duration);
    };

    video.onerror = () => {
      cleanup();
      reject(new Error("Could not read that video file. Please try an MP4 or WebM clip."));
    };

    video.src = objectUrl;
  });
}

export function validateStoryCaption(caption = "") {
  if (typeof caption !== "string") {
    return { valid: false, error: "Caption must be text." };
  }
  const trimmed = caption.trim();
  if (trimmed.length > STORY_CAPTION_MAX_LENGTH) {
    return {
      valid: false,
      error: `Caption cannot exceed ${STORY_CAPTION_MAX_LENGTH} characters.`,
    };
  }
  return { valid: true, caption: trimmed, error: null };
}

export function validateStoryTextDraft({
  text = "",
  background = "eclipse",
  caption = "",
} = {}) {
  const trimmedText = typeof text === "string" ? text.trim() : "";
  if (!trimmedText) {
    return { valid: false, error: "Write something for your text story." };
  }
  if (trimmedText.length > STORY_TEXT_MAX_LENGTH) {
    return {
      valid: false,
      error: `Story text cannot exceed ${STORY_TEXT_MAX_LENGTH} characters.`,
    };
  }
  if (!STORY_BG_MAP.has(background)) {
    return { valid: false, error: "Please choose a background gradient." };
  }

  const captionCheck = validateStoryCaption(caption);
  if (!captionCheck.valid) {
    return { valid: false, error: captionCheck.error };
  }

  return {
    valid: true,
    payload: {
      type: "text",
      text: trimmedText,
      background,
      ...(captionCheck.caption ? { caption: captionCheck.caption } : {}),
    },
    error: null,
  };
}
