import { useRef, useState } from "react";
import { useClerk, useUser } from "@clerk/react";
import {
  AlertCircle,
  Calendar,
  Camera,
  LogOut,
  Mail,
  ShieldCheck,
  SmilePlus,
  User,
} from "lucide-react";
import { useAuthStore } from "../store/useAuthStore.js";
import { DEFAULT_USER_DISPLAY_NAME } from "../lib/brand.js";
import { resizeAvatarFile } from "../lib/avatarResize.js";
import { isStatusActive } from "../lib/status.js";
import { useMediaQuery } from "../lib/useMediaQuery.js";
import { shouldShowMobileBottomPill } from "../lib/homeShell.js";
import OrbitRail from "../components/OrbitRail.jsx";
import MobileBottomPill from "../components/MobileBottomPill.jsx";
import ConnectionBanner from "../components/ConnectionBanner.jsx";
import StatusChip from "../components/StatusChip.jsx";
import SetStatusModal from "../components/SetStatusModal.jsx";
import { Button, GlassPanel, Spinner } from "../components/ui/index.js";

const ProfileSkeleton = () => (
  <GlassPanel
    className="w-full max-w-[640px] mx-auto p-6 sm:p-8 space-y-6"
    aria-busy="true"
    aria-label="Loading profile"
  >
    <div className="flex flex-col items-center gap-4">
      <div className="w-28 h-28 rounded-full bg-surface border border-rim animate-pulse motion-reduce:animate-none" />
      <div className="h-6 w-40 rounded-lg bg-surface animate-pulse motion-reduce:animate-none" />
      <div className="h-4 w-52 rounded-lg bg-surface/70 animate-pulse motion-reduce:animate-none" />
      <div className="h-11 w-36 rounded-xl bg-surface animate-pulse motion-reduce:animate-none" />
    </div>
    <div className="space-y-3 pt-4 border-t border-rim">
      <div className="h-12 w-full rounded-xl bg-surface animate-pulse motion-reduce:animate-none" />
      <div className="h-12 w-full rounded-xl bg-surface animate-pulse motion-reduce:animate-none" />
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
      <div className="h-16 rounded-xl bg-surface animate-pulse motion-reduce:animate-none" />
      <div className="h-16 rounded-xl bg-surface animate-pulse motion-reduce:animate-none" />
    </div>
  </GlassPanel>
);

const ProfilePage = () => {
  const { authUser, isCheckingAuth, isUpdatingProfile, updateProfile, clearAuth } =
    useAuthStore();
  const { user: clerkUser } = useUser();
  const { signOut } = useClerk();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const showMobilePill = shouldShowMobileBottomPill({
    isDesktop,
    hasSelectedUser: false,
  });

  const [selectedImg, setSelectedImg] = useState(null);
  const [uploadError, setUploadError] = useState("");
  const [isProcessingAvatar, setIsProcessingAvatar] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const changePhotoInputRef = useRef(null);

  const myStatus = authUser?.status || null;
  const hasMyStatus = isStatusActive(myStatus);

  const isUploading = isProcessingAvatar || isUpdatingProfile;

  const restorePhotoButtonFocus = () => {
    requestAnimationFrame(() => {
      const input = changePhotoInputRef.current;
      if (input && !input.disabled && typeof input.focus === "function") {
        input.focus();
      }
    });
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    // Reset input value so re-selecting the same file still fires onChange
    e.target.value = "";
    if (!file) return;

    setUploadError("");
    setIsProcessingAvatar(true);

    try {
      const { dataUrl } = await resizeAvatarFile(file);
      setSelectedImg(dataUrl);
      await updateProfile({ profilePic: dataUrl });
    } catch (error) {
      const message =
        error?.message || "Could not process that image. Please try another photo.";
      setUploadError(message);
    } finally {
      setIsProcessingAvatar(false);
      restorePhotoButtonFocus();
    }
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await signOut();
    } catch (err) {
      console.error("Clerk signOut error:", err);
    } finally {
      clearAuth();
      setIsLoggingOut(false);
    }
  };

  const displayName =
    clerkUser?.fullName || authUser?.fullName || DEFAULT_USER_DISPLAY_NAME;
  const displayEmail =
    clerkUser?.primaryEmailAddress?.emailAddress || authUser?.email || "";
  const avatarSrc =
    selectedImg || authUser?.profilePic || clerkUser?.imageUrl || "";
  const isProfileLoading = isCheckingAuth && !authUser;

  return (
    <div className="h-dvh bg-void flex flex-col">
      <ConnectionBanner />
      <div className="flex-1 min-h-0 flex items-center justify-center px-0 sm:px-4 sm:py-4">
        <div className="relative glass rounded-none sm:rounded-2xl border-0 sm:border border-rim w-full max-w-[1440px] h-full shadow-2xl flex overflow-hidden">
          <OrbitRail />

          <div
            data-profile-content
            className="flex-1 min-w-0 h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-8 scrollbar-thin scrollbar-thumb-rim"
          >
            <div className="w-full max-w-[640px] mx-auto space-y-5 motion-page-enter">
              <header className="space-y-1">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
                  Account
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-text">
                  Profile
                </h1>
              </header>

              {isProfileLoading ? (
                <ProfileSkeleton />
              ) : (
                <GlassPanel className="p-6 sm:p-8 space-y-6">
                  {/* Avatar, display name, email, and change photo */}
                  <section
                    aria-labelledby="profile-identity-heading"
                    className="flex flex-col items-center text-center gap-3"
                  >
                    <div className="orbit-ring-online">
                      {avatarSrc ? (
                        <img
                          src={avatarSrc}
                          alt={`${displayName}'s profile photo`}
                          className="w-28 h-28 rounded-full object-cover bg-surface block"
                        />
                      ) : (
                        <div
                          role="img"
                          aria-label={`${displayName}'s profile avatar`}
                          className="w-28 h-28 rounded-full bg-surface text-violet-300 flex items-center justify-center font-display text-4xl font-bold"
                        >
                          {displayName.charAt(0).toUpperCase() || "U"}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1 max-w-full">
                      <h2
                        id="profile-identity-heading"
                        className="font-display text-2xl font-bold text-text truncate"
                      >
                        {displayName}
                      </h2>
                      {displayEmail && (
                        <p className="font-mono text-xs text-muted truncate">
                          {displayEmail}
                        </p>
                      )}
                    </div>

                    {/* Keyboard-accessible change photo & status controls */}
                    <div className="pt-1 flex flex-col items-center gap-2.5">
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <label
                          htmlFor="avatar-upload"
                          aria-disabled={isUploading}
                          className={`relative inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium border border-rim bg-surface text-text transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-violet ${
                            isUploading
                              ? "opacity-60 cursor-not-allowed"
                              : "hover:bg-violet/15 hover:border-violet/40 cursor-pointer"
                          }`}
                        >
                          {isUploading ? (
                            <Spinner size="sm" label="Uploading profile photo" />
                          ) : (
                            <Camera className="w-4 h-4 text-violet-300" aria-hidden="true" />
                          )}
                          <span>{isUploading ? "Uploading..." : "Change photo"}</span>
                          <input
                            ref={changePhotoInputRef}
                            type="file"
                            id="avatar-upload"
                            className="sr-only"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleImageUpload}
                            disabled={isUploading}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => setIsStatusModalOpen(true)}
                          aria-label={hasMyStatus ? "Edit your status" : "Set status"}
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium border border-rim bg-surface text-text hover:bg-violet/15 hover:border-violet/40 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                        >
                          {hasMyStatus ? (
                            <StatusChip status={myStatus} compact />
                          ) : (
                            <>
                              <SmilePlus className="w-4 h-4 text-violet-300" aria-hidden="true" />
                              <span>Set status</span>
                            </>
                          )}
                        </button>
                      </div>

                      <p className="font-mono text-[11px] text-muted">
                        PNG, JPEG, or WebP · resized to 512px max
                      </p>

                      {uploadError && (
                        <p
                          role="alert"
                          data-profile-upload-error
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-danger"
                        >
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{uploadError}</span>
                        </p>
                      )}
                    </div>
                  </section>

                  {/* Account details */}
                  <section
                    aria-labelledby="profile-details-heading"
                    className="space-y-4 pt-5 border-t border-rim"
                  >
                    <h2
                      id="profile-details-heading"
                      className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted"
                    >
                      Account Details
                    </h2>

                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <div className="text-xs text-muted flex items-center gap-2">
                          <User className="w-4 h-4 text-muted" aria-hidden="true" />
                          <span>Full Name</span>
                        </div>
                        <div className="px-4 py-2.5 bg-void/70 rounded-xl border border-rim text-sm text-text">
                          {displayName}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-xs text-muted flex items-center gap-2">
                          <Mail className="w-4 h-4 text-muted" aria-hidden="true" />
                          <span>Email Address</span>
                        </div>
                        <div className="px-4 py-2.5 bg-void/70 rounded-xl border border-rim font-mono text-xs sm:text-sm text-text break-all">
                          {displayEmail || "—"}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="p-3.5 bg-void/60 rounded-xl border border-rim flex items-center gap-3">
                        <Calendar className="w-4 h-4 text-violet-300 shrink-0" aria-hidden="true" />
                        <div>
                          <p className="text-[11px] text-muted">Member Since</p>
                          <p className="font-mono text-xs font-medium text-text">
                            {authUser?.createdAt?.split("T")[0] || "Recently"}
                          </p>
                        </div>
                      </div>

                      <div className="p-3.5 bg-void/60 rounded-xl border border-rim flex items-center gap-3">
                        <ShieldCheck className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                        <div>
                          <p className="text-[11px] text-muted">Authentication</p>
                          <p className="text-xs font-medium text-success">
                            Verified (Clerk)
                          </p>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Logout action */}
                  <div className="pt-5 border-t border-rim flex justify-end">
                    <Button
                      type="button"
                      variant="danger"
                      loading={isLoggingOut}
                      disabled={isLoggingOut}
                      onClick={handleLogout}
                      className="w-full sm:w-auto min-h-[44px]"
                    >
                      <LogOut className="w-4 h-4" aria-hidden="true" />
                      <span>{isLoggingOut ? "Logging out..." : "Log out"}</span>
                    </Button>
                  </div>
                </GlassPanel>
              )}
            </div>
          </div>
        </div>
      </div>

      <SetStatusModal
        isOpen={isStatusModalOpen}
        onClose={() => setIsStatusModalOpen(false)}
        currentStatus={myStatus}
      />

      <MobileBottomPill visible={showMobilePill} />
    </div>
  );
};

export default ProfilePage;
