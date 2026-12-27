import mongoose from "mongoose";

export const STORY_TYPES = ["image", "video", "text"];
export const STORY_BACKGROUNDS = ["eclipse", "violet", "crimson", "midnight", "corona"];
export const MAX_STORY_TEXT_LENGTH = 200;
export const MAX_STORY_CAPTION_LENGTH = 100;
export const MAX_STORY_VIDEO_DURATION_SECONDS = 15;
export const STORY_TTL_MS = 24 * 60 * 60 * 1000;

const storyMediaSchema = new mongoose.Schema(
  {
    uploadId: {
      type: String,
      required: true,
    },
    publicId: {
      type: String,
      required: true,
    },
    url: {
      type: String,
      required: true,
    },
    resourceType: {
      type: String,
      enum: ["image", "video"],
      required: true,
    },
    width: {
      type: Number,
      default: null,
    },
    height: {
      type: Number,
      default: null,
    },
    durationSeconds: {
      type: Number,
      default: null,
    },
  },
  { _id: false }
);

/**
 * 24-hour friends-only story.
 *
 * Intentionally does NOT define a MongoDB TTL index on `expiresAt`:
 * Cloudinary assets must be deleted BEFORE removing the Story document so
 * failed media deletions can be retried cleanly by the periodic cleanup sweep.
 *
 * Security note: Cloudinary delivery URLs are not secret (same as chat images);
 * access control is enforced at request time via accepted-friendship checks on
 * all API endpoints, while keeping the legacy `pulse/stories/<userId>` folder.
 */
const storySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  type: {
    type: String,
    enum: STORY_TYPES,
    required: true,
  },
  media: {
    type: storyMediaSchema,
    default: null,
  },
  text: {
    type: String,
    default: "",
    maxlength: MAX_STORY_TEXT_LENGTH,
  },
  background: {
    type: String,
    enum: [...STORY_BACKGROUNDS, null],
    default: null,
  },
  caption: {
    type: String,
    default: "",
    maxlength: MAX_STORY_CAPTION_LENGTH,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    required: true,
  },
  expiresAt: {
    type: Date,
    required: true,
    index: true,
  },
});

storySchema.index({ userId: 1, expiresAt: -1 });
storySchema.index({ "media.uploadId": 1 }, { unique: true, sparse: true });

const Story = mongoose.model("Story", storySchema);

export default Story;
