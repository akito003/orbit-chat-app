import mongoose from "mongoose";

export const MAX_MESSAGE_TEXT_LENGTH = 4000;
export const DELETE_FOR_EVERYONE_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const MESSAGE_TYPES = Object.freeze(["text", "call"]);
export const CALL_MESSAGE_STATUSES = Object.freeze([
  "completed",
  "missed",
  "rejected",
  "cancelled",
]);

const callInfoSchema = new mongoose.Schema(
  {
    mode: {
      type: String,
      enum: ["audio", "video"],
      default: "audio",
      required: true,
    },
    status: {
      type: String,
      enum: CALL_MESSAGE_STATUSES,
      required: true,
    },
    durationSeconds: {
      type: Number,
      min: 0,
      default: 0,
    },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    type: {
      type: String,
      enum: MESSAGE_TYPES,
      default: "text",
    },
    text: {
      type: String,
      maxlength: [MAX_MESSAGE_TEXT_LENGTH, "Message cannot exceed 4000 characters"],
    },
    image: {
      type: String,
    },
    video: {
      type: String,
    },
    call: {
      type: callInfoSchema,
      default: undefined,
      required: [
        function () {
          return this.type === "call";
        },
        "Call metadata with status is required for call messages",
      ],
      validate: {
        validator(value) {
          if (this.type === "call") {
            return Boolean(value && value.status);
          }
          return value === undefined || value === null;
        },
        message: "Call metadata is only allowed when message type is 'call'",
      },
    },
    callId: {
      type: String,
      unique: true,
      sparse: true,
    },
    uploadId: {
      type: String,
      unique: true,
      sparse: true,
    },
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    deletedFor: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
      ],
      default: [],
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    seenAt: {
      type: Date,
      default: null,
    },
    receiptsTracked: {
      type: Boolean,
    },
  },
  { timestamps: true }
);

messageSchema.index({ senderId: 1, receiverId: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, senderId: 1, createdAt: -1 });

const Message = mongoose.model("Message", messageSchema);

export default Message;
