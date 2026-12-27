import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pause,
  Play,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import ModalDialog from "./ModalDialog.jsx";
import { Button, Spinner } from "./ui/index.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useStoryStore } from "../store/useStoryStore.js";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";
import { getStoryBackgroundStyle } from "../lib/storyMedia.js";
import {
  STORY_IMAGE_DURATION_MS,
  STORY_TEXT_DURATION_MS,
  formatStoryAriaPosition,
  formatStoryTimeAgo,
  getNextPreloadMedia,
} from "../lib/stories.js";

const SWIPE_CLOSE_THRESHOLD_PX = 80;

const StoryViewerContent = () => {
  const authUser = useAuthStore((s) => s.authUser);
  const feedGroups = useStoryStore((s) => s.feedGroups);
  const viewerGroupIndex = useStoryStore((s) => s.viewerGroupIndex);
  const viewerStoryIndex = useStoryStore((s) => s.viewerStoryIndex);
  const viewerCountsByStory = useStoryStore((s) => s.viewerCountsByStory);
  const viewersByStory = useStoryStore((s) => s.viewersByStory);
  const closeViewer = useStoryStore((s) => s.closeViewer);
  const nextStory = useStoryStore((s) => s.nextStory);
  const prevStory = useStoryStore((s) => s.prevStory);
  const markStoryViewed = useStoryStore((s) => s.markStoryViewed);
  const loadViewers = useStoryStore((s) => s.loadViewers);
  const deleteStory = useStoryStore((s) => s.deleteStory);

  const reducedMotion = usePrefersReducedMotion();

  const [progressState, setProgressState] = useState({ storyId: null, value: 0 });
  const [isHolding, setIsHolding] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "hidden"
  );
  const [isMuted, setIsMuted] = useState(true);
  const [isViewersOpen, setIsViewersOpen] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  const videoRef = useRef(null);
  const elapsedRef = useRef(0);
  const lastFrameRef = useRef(null);
  const touchStartYRef = useRef(null);
  const holdActiveRef = useRef(false);
  const viewersBtnRef = useRef(null);

  const group = feedGroups[viewerGroupIndex] || null;
  const stories = group?.stories || [];
  const story = stories[viewerStoryIndex] || null;
  const storyId = story?._id || null;
  const ownerId = group?.user?._id || null;
  const isOwn = Boolean(authUser?._id && ownerId && authUser._id === ownerId);
  const isVideo = story?.type === "video";
  const isPaused = isHolding || isTabHidden || isViewersOpen || isConfirmingDelete;
  const progress = progressState.storyId === storyId ? progressState.value : 0;

  const preloadMedia = useMemo(
    () => getNextPreloadMedia(feedGroups, viewerGroupIndex, viewerStoryIndex),
    [feedGroups, viewerGroupIndex, viewerStoryIndex]
  );

  // Reset per-story runtime progress when switching stories
  useEffect(() => {
    elapsedRef.current = 0;
    lastFrameRef.current = null;
  }, [storyId]);

  // Mark incoming friend stories as viewed once the first time they are shown
  useEffect(() => {
    if (!storyId || !ownerId || isOwn) return;
    markStoryViewed(storyId, ownerId);
  }, [storyId, ownerId, isOwn, markStoryViewed]);

  // Preload next story's image or video asset
  useEffect(() => {
    if (!preloadMedia?.url || typeof document === "undefined") return;
    if (preloadMedia.resourceType === "image") {
      const img = new Image();
      img.src = preloadMedia.url;
      return;
    }
    const link = document.createElement("link");
    link.rel = "preload";
    link.as = "video";
    link.href = preloadMedia.url;
    document.head.appendChild(link);
    return () => {
      link.remove();
    };
  }, [preloadMedia]);

  // Pause automatically when the browser tab becomes hidden
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibilityChange = () => {
      setIsTabHidden(document.visibilityState === "hidden");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // Image & text story timer (5 seconds) driven by requestAnimationFrame
  useEffect(() => {
    if (!storyId || isVideo || isPaused) {
      lastFrameRef.current = null;
      return;
    }

    const durationMs =
      story?.type === "text" ? STORY_TEXT_DURATION_MS : STORY_IMAGE_DURATION_MS;
    let rafId = 0;

    const tick = (now) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      } else {
        elapsedRef.current += now - lastFrameRef.current;
        lastFrameRef.current = now;
      }

      const ratio = Math.min(1, elapsedRef.current / durationMs);
      setProgressState({ storyId, value: ratio });

      if (ratio >= 1) {
        elapsedRef.current = 0;
        lastFrameRef.current = null;
        setProgressState({ storyId, value: 0 });
        nextStory();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [storyId, story?.type, isVideo, isPaused, nextStory]);

  // Sync video play/pause with pause state
  useEffect(() => {
    const vid = videoRef.current;
    if (!isVideo || !vid) return;
    if (isPaused) {
      vid.pause?.();
    } else {
      vid.play?.()?.catch?.(() => {
        // Autoplay may be blocked if unmuted on some browsers
      });
    }
  }, [isVideo, isPaused, storyId]);

  const handleGoNext = useCallback(() => {
    setIsViewersOpen(false);
    setIsConfirmingDelete(false);
    elapsedRef.current = 0;
    lastFrameRef.current = null;
    setProgressState({ storyId: null, value: 0 });
    nextStory();
  }, [nextStory]);

  const handleGoPrev = useCallback(() => {
    setIsViewersOpen(false);
    setIsConfirmingDelete(false);
    elapsedRef.current = 0;
    lastFrameRef.current = null;
    setProgressState({ storyId: null, value: 0 });
    prevStory();
  }, [prevStory]);

  // Keyboard navigation: ArrowLeft, ArrowRight, Space to pause/resume
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        handleGoNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        handleGoPrev();
      } else if (event.key === " " && !isViewersOpen && !isConfirmingDelete) {
        event.preventDefault();
        setIsHolding((p) => !p);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleGoNext, handleGoPrev, isViewersOpen, isConfirmingDelete]);

  const handleOpenViewers = () => {
    if (!storyId || !isOwn) return;
    setIsConfirmingDelete(false);
    setIsViewersOpen(true);
    loadViewers(storyId);
  };

  const handleCloseViewers = () => {
    setIsViewersOpen(false);
    viewersBtnRef.current?.focus?.();
  };

  const handleConfirmDelete = async () => {
    if (!storyId || isDeleting) return;
    setIsDeleting(true);
    const ok = await deleteStory(storyId);
    setIsDeleting(false);
    if (ok) {
      setIsConfirmingDelete(false);
      setIsViewersOpen(false);
      elapsedRef.current = 0;
      lastFrameRef.current = null;
      setProgressState({ storyId: null, value: 0 });
    }
  };

  const handleStageClick = (event) => {
    if (isViewersOpen || isConfirmingDelete) return;
    if (holdActiveRef.current) {
      holdActiveRef.current = false;
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = (event.clientX - rect.left) / rect.width;
    if (relX < 1 / 3) {
      handleGoPrev();
    } else if (relX > 2 / 3) {
      handleGoNext();
    }
  };

  const holdTimerRef = useRef(null);
  const startHold = () => {
    if (isViewersOpen || isConfirmingDelete) return;
    holdTimerRef.current = setTimeout(() => {
      holdActiveRef.current = true;
      setIsHolding(true);
    }, 180);
  };
  const endHold = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setIsHolding(false);
  };

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, []);

  const handleTouchStart = (event) => {
    if (isViewersOpen || isConfirmingDelete) return;
    touchStartYRef.current = event.touches?.[0]?.clientY ?? null;
  };

  const handleTouchMove = (event) => {
    if (touchStartYRef.current === null) return;
    const currentY = event.touches?.[0]?.clientY ?? touchStartYRef.current;
    const deltaY = currentY - touchStartYRef.current;
    if (deltaY > 0) {
      setDragOffsetY(deltaY);
    }
  };

  const handleTouchEnd = () => {
    if (dragOffsetY > SWIPE_CLOSE_THRESHOLD_PX) {
      closeViewer();
    }
    touchStartYRef.current = null;
    setDragOffsetY(0);
  };

  if (!group || !story) return null;

  const ownerName = isOwn ? "Your story" : group.user?.fullName || "Friend";
  const ariaAnnouncement = formatStoryAriaPosition(
    ownerName,
    viewerStoryIndex,
    stories.length
  );
  const viewCount =
    viewerCountsByStory[story._id] ?? viewersByStory[story._id]?.totalCount ?? 0;
  const viewersEntry = viewersByStory[story._id] || {
    viewers: [],
    totalCount: viewCount,
    isLoading: false,
    error: null,
  };

  return (
    <div
      className="relative w-full h-dvh bg-void text-text flex flex-col overflow-hidden select-none"
      style={
        !reducedMotion && dragOffsetY > 0
          ? { transform: `translateY(${dragOffsetY}px)` }
          : undefined
      }
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Polite screen reader announcement */}
      <div role="status" aria-live="polite" className="sr-only">
        {ariaAnnouncement}
      </div>

      {/* Top overlay: segmented progress bars & header */}
      <div className="relative z-20 px-3 sm:px-6 pt-3 sm:pt-5 pb-3 bg-gradient-to-b from-void/85 to-transparent space-y-3">
        <div
          className="flex items-center gap-1.5 max-w-2xl mx-auto"
          aria-hidden="true"
        >
          {stories.map((item, idx) => {
            const fillPct =
              idx < viewerStoryIndex
                ? 100
                : idx === viewerStoryIndex
                ? Math.round(progress * 100)
                : 0;
            return (
              <div
                key={item._id}
                className="h-1 flex-1 rounded-full bg-text/25 overflow-hidden"
              >
                <div
                  className="h-full bg-text"
                  style={{ width: `${fillPct}%` }}
                />
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 max-w-2xl mx-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            {group.user?.profilePic ? (
              <img
                src={group.user.profilePic}
                alt={ownerName}
                className="w-9 h-9 rounded-full object-cover bg-surface border border-rim shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-surface border border-rim text-violet-300 flex items-center justify-center font-bold text-xs shrink-0">
                {ownerName.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h2
                id="story-viewer-title"
                className="text-sm font-semibold text-text truncate"
              >
                {ownerName}
              </h2>
              <p className="font-mono text-[11px] text-muted">
                {formatStoryTimeAgo(story.createdAt)} · {viewerStoryIndex + 1}/{stories.length}
                {isPaused ? " · Paused" : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isVideo && (
              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                aria-label={isMuted ? "Unmute story video" : "Mute story video"}
                className="min-w-[44px] min-h-[44px] rounded-full bg-surface/80 border border-rim text-text flex items-center justify-center hover:bg-surface cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsHolding((p) => !p)}
              aria-label={isPaused ? "Resume story" : "Pause story"}
              className="min-w-[44px] min-h-[44px] rounded-full bg-surface/80 border border-rim text-text flex items-center justify-center hover:bg-surface cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              {isPaused ? (
                <Play className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Pause className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={closeViewer}
              aria-label="Close story viewer"
              className="min-w-[44px] min-h-[44px] rounded-full bg-surface/80 border border-rim text-text flex items-center justify-center hover:bg-surface cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Main media stage with left/right tap zones and press-and-hold */}
      <div
        data-story-stage
        className="relative flex-1 min-h-0 flex items-center justify-center px-3 sm:px-6 pb-4"
        onClick={handleStageClick}
        onPointerDown={startHold}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
      >
        {/* Desktop nav buttons */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleGoPrev();
          }}
          aria-label="Previous story"
          className="hidden sm:flex absolute left-4 z-20 min-w-[44px] min-h-[44px] rounded-full bg-surface/75 border border-rim text-text items-center justify-center hover:bg-surface cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="relative w-full max-w-lg h-full max-h-[76dvh] rounded-2xl overflow-hidden border border-rim bg-surface flex items-center justify-center">
          {story.type === "image" && story.media?.url && (
            <img
              key={story._id}
              src={story.media.url}
              alt={story.caption || `${ownerName}'s story`}
              draggable={false}
              className="w-full h-full object-contain bg-void"
            />
          )}

          {story.type === "video" && story.media?.url && (
            <video
              key={story._id}
              ref={videoRef}
              src={story.media.url}
              autoPlay
              muted={isMuted}
              playsInline
              onTimeUpdate={(e) => {
                const vid = e.currentTarget;
                if (vid.duration && Number.isFinite(vid.duration)) {
                  setProgressState({
                    storyId,
                    value: Math.min(1, vid.currentTime / vid.duration),
                  });
                }
              }}
              onEnded={handleGoNext}
              aria-label={story.caption || `${ownerName}'s video story`}
              className="w-full h-full object-contain bg-void"
            />
          )}

          {story.type === "text" && (
            <div
              key={story._id}
              className="w-full h-full flex items-center justify-center p-8 text-center"
              style={getStoryBackgroundStyle(story.background)}
            >
              <p className="font-display text-2xl sm:text-3xl font-bold text-text leading-snug break-words max-w-full">
                {story.text}
              </p>
            </div>
          )}

          {story.caption && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-void/90 via-void/65 to-transparent px-4 pt-8 pb-4">
              <p className="text-sm text-text text-center break-words">
                {story.caption}
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleGoNext();
          }}
          aria-label="Next story"
          className="hidden sm:flex absolute right-4 z-20 min-w-[44px] min-h-[44px] rounded-full bg-surface/75 border border-rim text-text items-center justify-center hover:bg-surface cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
        >
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Own story controls: view count & inline delete confirm */}
      {isOwn && (
        <div className="relative z-20 px-4 pb-5 pt-2 max-w-lg w-full mx-auto flex items-center justify-between gap-3">
          {isConfirmingDelete ? (
            <div className="w-full rounded-2xl bg-surface border border-danger/40 px-4 py-2.5 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-text">
                Delete this story?
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isDeleting}
                  onClick={() => setIsConfirmingDelete(false)}
                  className="min-h-[44px]"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  loading={isDeleting}
                  disabled={isDeleting}
                  onClick={handleConfirmDelete}
                  className="min-h-[44px]"
                >
                  {isDeleting ? "Deleting..." : "Confirm"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <button
                ref={viewersBtnRef}
                type="button"
                onClick={handleOpenViewers}
                aria-label={`Viewers: ${viewCount}`}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-surface/85 border border-rim px-4 text-xs font-mono text-text hover:border-violet/45 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              >
                <Eye className="w-4 h-4 text-violet-300" aria-hidden="true" />
                <span>{viewCount}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsConfirmingDelete(true)}
                aria-label="Delete story"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-surface/85 border border-rim px-4 text-xs font-medium text-danger hover:border-danger/50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>Delete</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Own story viewers bottom sheet */}
      {isOwn && isViewersOpen && (
        <div
          data-story-viewers-sheet
          className="absolute inset-x-0 bottom-0 z-30 max-h-[60dvh] rounded-t-3xl bg-surface border-t border-rim shadow-2xl flex flex-col"
          role="region"
          aria-label="Story viewers"
        >
          <div className="px-5 py-3.5 border-b border-rim flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-violet-300" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-text">
                Viewers ({viewersEntry.totalCount})
              </h3>
            </div>
            <button
              type="button"
              onClick={handleCloseViewers}
              aria-label="Close viewers list"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-muted hover:text-text hover:bg-void/60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-3">
            {viewersEntry.isLoading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted">
                <Spinner size="sm" label="Loading viewers" />
                <span>Loading viewers...</span>
              </div>
            ) : viewersEntry.error ? (
              <p className="py-4 inline-flex items-center gap-2 text-xs text-danger">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{viewersEntry.error}</span>
              </p>
            ) : viewersEntry.viewers.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted">
                No views yet.
              </p>
            ) : (
              <ul className="divide-y divide-rim">
                {viewersEntry.viewers.map((entry) => (
                  <li
                    key={`${entry.user?._id}-${entry.viewedAt}`}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {entry.user?.profilePic ? (
                        <img
                          src={entry.user.profilePic}
                          alt={entry.user.fullName || "Viewer"}
                          className="w-9 h-9 rounded-full object-cover bg-void shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-void text-violet-300 flex items-center justify-center text-xs font-bold shrink-0">
                          {entry.user?.fullName?.charAt(0)?.toUpperCase() || "U"}
                        </div>
                      )}
                      <span className="text-sm font-medium text-text truncate">
                        {entry.user?.fullName || "Friend"}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-muted shrink-0">
                      {formatStoryTimeAgo(entry.viewedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const StoryViewerModal = () => {
  const viewerOpen = useStoryStore((s) => s.viewerOpen);
  const closeViewer = useStoryStore((s) => s.closeViewer);

  return (
    <ModalDialog
      isOpen={viewerOpen}
      onClose={closeViewer}
      labelledBy="story-viewer-title"
      dialogClassName="m-0 w-screen h-dvh max-w-none max-h-none bg-void p-0 border-0 text-text focus:outline-none overflow-hidden"
      panelClassName="w-full h-full"
    >
      {viewerOpen && <StoryViewerContent />}
    </ModalDialog>
  );
};

export default StoryViewerModal;
