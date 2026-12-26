import { useState } from "react";
import { useAuthStore } from "../store/useAuthStore.js";
import { DEFAULT_USER_DISPLAY_NAME } from "../lib/brand.js";
import { useUser } from "@clerk/react";
import { Camera, Mail, User, Calendar, ShieldCheck, ArrowLeft, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";

const ALLOWED_AVATAR_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const ProfilePage = () => {
  const { authUser, isUpdatingProfile, updateProfile } = useAuthStore();
  const { user: clerkUser } = useUser();
  const [selectedImg, setSelectedImg] = useState(null);

  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      toast.error("Please select a PNG, JPEG, or WebP image");
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      toast.error("Image size must be less than 2MB");
      return;
    }

    const reader = new FileReader();
    reader.readAsDataURL(file);

    reader.onload = async () => {
      const base64Image = reader.result;
      setSelectedImg(base64Image);
      await updateProfile({ profilePic: base64Image });
    };
  };

  const displayName = clerkUser?.fullName || authUser?.fullName || DEFAULT_USER_DISPLAY_NAME;
  const displayEmail = clerkUser?.primaryEmailAddress?.emailAddress || authUser?.email || "";

  return (
    <div className="motion-page-enter min-h-dvh pt-20 pb-10 px-4 bg-void">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Top bar with back button */}
        <div className="flex items-center gap-3 mb-2">
          <Link
            to="/"
            className="p-2 rounded-xl bg-surface border border-rim text-muted hover:text-text transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-xl font-display font-bold text-text">Profile Settings</h1>
            <p className="text-xs text-muted">
              Manage your profile photo and view account credentials
            </p>
          </div>
        </div>

        {/* Profile Card */}
        <div className="glass rounded-2xl p-6 space-y-6">
          {/* Avatar upload section */}
          <div className="flex flex-col items-center gap-3">
            <div className="relative">
              <img
                src={
                  selectedImg ||
                  authUser?.profilePic ||
                  clerkUser?.imageUrl ||
                  "https://avatar.iran.liara.run/public/boy"
                }
                alt="Profile"
                className="w-28 h-28 rounded-full object-cover border-4 border-surface shadow-xl"
              />
              <label
                htmlFor="avatar-upload"
                className={`absolute bottom-0 right-0 bg-violet-button hover:bg-violet p-2.5 rounded-full cursor-pointer shadow-hard transition-colors ${
                  isUpdatingProfile ? "animate-pulse motion-reduce:animate-none pointer-events-none" : ""
                }`}
              >
                {isUpdatingProfile ? (
                  <Loader2 className="w-4 h-4 text-white animate-spin motion-reduce:animate-none" />
                ) : (
                  <Camera className="w-4 h-4 text-white" />
                )}
                <input
                  type="file"
                  id="avatar-upload"
                  className="hidden"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageUpload}
                  disabled={isUpdatingProfile}
                />
              </label>
            </div>
            <p className="text-xs text-muted">
              {isUpdatingProfile
                ? "Uploading image to Cloudinary..."
                : "Click the camera icon to update your photo"}
            </p>
          </div>

          {/* User info details */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="text-xs text-muted flex items-center gap-2">
                <User className="w-4 h-4 text-muted" />
                Full Name
              </div>
              <div className="px-4 py-2.5 bg-void/70 rounded-xl border border-rim text-sm text-text">
                {displayName}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-muted flex items-center gap-2">
                <Mail className="w-4 h-4 text-muted" />
                Email Address
              </div>
              <div className="px-4 py-2.5 bg-void/70 rounded-xl border border-rim text-sm text-text">
                {displayEmail}
              </div>
            </div>
          </div>

          {/* Account status info */}
          <div className="pt-4 border-t border-rim grid grid-cols-2 gap-4">
            <div className="p-3 bg-void/60 rounded-xl border border-rim flex items-center gap-3">
              <Calendar className="w-4 h-4 text-violet-300" />
              <div>
                <p className="text-[11px] text-muted">Member Since</p>
                <p className="text-xs font-medium text-text">
                  {authUser?.createdAt?.split("T")[0] || "Recently"}
                </p>
              </div>
            </div>

            <div className="p-3 bg-void/60 rounded-xl border border-rim flex items-center gap-3">
              <ShieldCheck className="w-4 h-4 text-success" />
              <div>
                <p className="text-[11px] text-muted">Authentication</p>
                <p className="text-xs font-medium text-success">Verified (Clerk)</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProfilePage;
