export const MAX_AVATAR_SIDE_PX = 512;
export const AVATAR_EXPORT_QUALITY = 0.85;
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const ALLOWED_AVATAR_INPUT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

/**
 * Computes resized dimensions preserving aspect ratio so the longest side
 * is at most `maxSide`. Never upscales smaller images.
 */
export function computeAvatarDimensions(
  width,
  height,
  maxSide = MAX_AVATAR_SIDE_PX
) {
  const safeW = Number(width);
  const safeH = Number(height);
  if (!Number.isFinite(safeW) || !Number.isFinite(safeH) || safeW <= 0 || safeH <= 0) {
    throw new Error("Invalid image dimensions.");
  }

  const longest = Math.max(safeW, safeH);
  if (longest <= maxSide) {
    return {
      width: Math.round(safeW),
      height: Math.round(safeH),
    };
  }

  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

/**
 * Estimates the decoded byte length of a base64 data URL.
 */
export function getDecodedDataUrlBytes(dataUrl) {
  if (typeof dataUrl !== "string") return 0;
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1);
  if (!base64) return 0;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/**
 * Exports a canvas as WebP at `quality`, falling back to JPEG if WebP encoding
 * is unsupported by the runtime.
 */
export function exportCanvasDataUrl(
  canvas,
  { quality = AVATAR_EXPORT_QUALITY } = {}
) {
  const webpUrl = canvas.toDataURL("image/webp", quality);
  if (typeof webpUrl === "string" && webpUrl.startsWith("data:image/webp")) {
    return { dataUrl: webpUrl, mimeType: "image/webp" };
  }

  const jpegUrl = canvas.toDataURL("image/jpeg", quality);
  return { dataUrl: jpegUrl, mimeType: "image/jpeg" };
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
 * Validates, resizes (max 512px longest side), and compresses an avatar image
 * to WebP (or JPEG fallback) at quality 0.85, enforcing the 2 MB server limit.
 */
export async function resizeAvatarFile(
  file,
  {
    maxSide = MAX_AVATAR_SIDE_PX,
    quality = AVATAR_EXPORT_QUALITY,
    maxBytes = MAX_AVATAR_BYTES,
    _loadImage = defaultLoadImage,
    _createCanvas = defaultCreateCanvas,
  } = {}
) {
  if (!file) {
    throw new Error("Please select an image file.");
  }

  if (typeof file.type !== "string" || !file.type.startsWith("image/")) {
    throw new Error("Please select a valid image file (PNG, JPEG, or WebP).");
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
    throw new Error("Compressed image is still larger than 2 MB. Please pick a smaller image.");
  }

  return { dataUrl, mimeType, width, height, bytes };
}
