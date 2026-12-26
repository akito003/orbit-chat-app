import mongoose from "mongoose";

const userStatusSchema = new mongoose.Schema(
  {
    emoji: {
      type: String,
      default: "",
      maxlength: 8,
    },
    text: {
      type: String,
      default: "",
      maxlength: 40,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    updatedAt: {
      type: Date,
      required: true,
    },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    clerkId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
    },
    fullName: {
      type: String,
      required: true,
    },
    password: {
      type: String,
      required: false,
      select: false,
    },
    migratingAt: {
      type: Date,
      default: null,
      select: false,
    },
    migrationLockToken: {
      type: String,
      default: null,
      select: false,
    },
    profilePic: {
      type: String,
      default: "",
    },
    status: {
      type: userStatusSchema,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ "status.expiresAt": 1 }, { sparse: true });

const User = mongoose.model("User", userSchema);

export default User;
