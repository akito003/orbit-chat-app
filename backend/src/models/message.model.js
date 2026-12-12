import mongoose from "mongoose";

export const MAX_MESSAGE_TEXT_LENGTH = 4000;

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
    uploadId: {
      type: String,
      unique: true,
      sparse: true,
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
