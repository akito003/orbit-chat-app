import { useEffect, useRef, useState } from "react";
import { AlertCircle, Clock, ImagePlus, Type, Upload, X } from "lucide-react";
import ModalDialog from "./ModalDialog.jsx";
import { Button } from "./ui/index.js";
import { useStoryStore } from "../store/useStoryStore.js";
import {
  STORY_BACKGROUNDS,
  STORY_CAPTION_MAX_LENGTH,
  STORY_TEXT_MAX_LENGTH,
  STORY_VIDEO_ALLOWED_TYPES,
  compressStoryImage,
  getStoryBackgroundStyle,
  readVideoDuration,
  validateStoryCaption,
  validateStoryTextDraft,
  validateStoryVideoFile,
} from "../lib/storyMedia.js";

const TABS = [
  { id: "media", label: "Photo or Video", icon: ImagePlus },
  { id: "text", label: "Text", icon: Type },
];

const StoryComposerForm = ({ onClose }) => {
  const createStory = useStoryStore((s) => s.createStory);
  const isCreating = useStoryStore((s) => s.isCreating);
  const uploadProgress = useStoryStore((s) => s.uploadProgress);

  const [activeTab, setActiveTab] = useState("media");
  const [mediaKind, setMediaKind] = useState(null); // "image" | "video" | null
  const [mediaFile, setMediaFile] = useState(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState("");
  const [mediaMetaLabel, setMediaMetaLabel] = useState("");
  const [isPreparing, setIsPreparing] = useState(false);

  const [text, setText] = useState("");
  const [background, setBackground] = useState(STORY_BACKGROUNDS[0].id);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");

  const fileInputRef = useRef(null);
  const previewUrlRef = useRef("");

  const revokePreview = () => {
    if (previewUrlRef.current && previewUrlRef.current.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = "";
  };

  useEffect(() => {
    return () => revokePreview();
  }, []);

  const resetMediaSelection = () => {
    revokePreview();
    setMediaKind(null);
    setMediaFile(null);
    setMediaPreviewUrl("");
    setMediaMetaLabel("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleTabKeyDown = (event, currentIndex) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const dir = event.key === "ArrowRight" ? 1 : -1;
      const nextIndex = (currentIndex + dir + TABS.length) % TABS.length;
      setActiveTab(TABS[nextIndex].id);
      setError("");
    }
  };

  const handleFileChange = async (event) => {
    const picked = event.target.files?.[0];
    if (!picked) return;
    setError("");
    resetMediaSelection();

    const mime = typeof picked.type === "string" ? picked.type.toLowerCase() : "";

    if (mime.startsWith("image/")) {
      setIsPreparing(true);
      try {
        const compressed = await compressStoryImage(picked);
        setMediaKind("image");
        setMediaFile(compressed.file);
        setMediaPreviewUrl(compressed.dataUrl);
        setMediaMetaLabel(`${compressed.width}×${compressed.height} · ${Math.round(compressed.bytes / 1024)} KB`);
      } catch (err) {
        setError(err?.message || "Could not prepare that photo.");
      } finally {
        setIsPreparing(false);
      }
      return;
    }

    if (mime.startsWith("video/") || STORY_VIDEO_ALLOWED_TYPES.includes(mime)) {
      const prelim = validateStoryVideoFile(picked);
      if (!prelim.valid) {
        setError(prelim.error);
        return;
      }

      setIsPreparing(true);
      try {
        const duration = await readVideoDuration(picked);
        const check = validateStoryVideoFile(picked, { durationSeconds: duration });
        if (!check.valid) {
          setError(check.error);
          return;
        }
        const objUrl = URL.createObjectURL(picked);
        previewUrlRef.current = objUrl;
        setMediaKind("video");
        setMediaFile(picked);
        setMediaPreviewUrl(objUrl);
        setMediaMetaLabel(`${duration.toFixed(1)}s · ${(picked.size / (1024 * 1024)).toFixed(1)} MB`);
      } catch (err) {
        setError(err?.message || "Could not read video metadata.");
      } finally {
        setIsPreparing(false);
      }
      return;
    }

    setError("Please choose a photo (PNG, JPEG, WebP) or a video (MP4, WebM).");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isCreating || isPreparing) return;

    if (activeTab === "text") {
      const check = validateStoryTextDraft({ text, background, caption });
      if (!check.valid) {
        setError(check.error);
        return;
      }
      setError("");
      const created = await createStory(check.payload);
      if (created) {
        onClose?.();
      } else {
        setError(useStoryStore.getState().error || "Failed to share story.");
      }
      return;
    }

    if (!mediaFile || !mediaKind) {
      setError("Please pick a photo or video to share.");
      return;
    }

    const captionCheck = validateStoryCaption(caption);
    if (!captionCheck.valid) {
      setError(captionCheck.error);
      return;
    }

    setError("");
    const created = await createStory({
      type: mediaKind,
      file: mediaFile,
      caption: captionCheck.caption,
    });
    if (created) {
      onClose?.();
    } else {
      setError(useStoryStore.getState().error || "Failed to share story.");
    }
  };

  const busy = isCreating || isPreparing;
  const errorId = error ? "story-composer-error" : undefined;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* Tabs: Photo or Video / Text */}
        <div
          role="tablist"
          aria-label="Story type"
          className="grid grid-cols-2 gap-1.5 rounded-xl bg-void/70 border border-rim p-1"
        >
          {TABS.map((tab, index) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`story-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`story-panel-${tab.id}`}
                disabled={busy}
                onClick={() => {
                  setActiveTab(tab.id);
                  setError("");
                }}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                  selected
                    ? "bg-violet-button text-white"
                    : "text-muted hover:text-text"
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Photo or Video panel */}
        {activeTab === "media" && (
          <div
            role="tabpanel"
            id="story-panel-media"
            aria-labelledby="story-tab-media"
            className="space-y-4"
          >
            <input
              ref={fileInputRef}
              id="story-media-file-input"
              type="file"
              accept="image/png,image/jpeg,image/webp,video/mp4,video/webm"
              disabled={busy}
              onChange={handleFileChange}
              className="sr-only"
            />

            {mediaPreviewUrl ? (
              <div className="space-y-2.5">
                <div className="relative rounded-2xl overflow-hidden bg-void border border-rim aspect-[9/12] max-h-72 mx-auto flex items-center justify-center">
                  {mediaKind === "image" ? (
                    <img
                      src={mediaPreviewUrl}
                      alt="Story photo preview"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <video
                      src={mediaPreviewUrl}
                      controls
                      muted
                      playsInline
                      aria-label="Story video preview"
                      className="w-full h-full object-contain"
                    />
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={resetMediaSelection}
                    aria-label="Remove selected media"
                    className="absolute top-2.5 right-2.5 min-w-[44px] min-h-[44px] rounded-full bg-void/80 border border-rim text-text flex items-center justify-center hover:bg-void cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                {mediaMetaLabel && (
                  <p className="text-center font-mono text-[11px] text-muted">
                    {mediaMetaLabel}
                  </p>
                )}
              </div>
            ) : (
              <label
                htmlFor="story-media-file-input"
                className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-violet/45 bg-void/50 hover:bg-violet/10 hover:border-violet transition-colors px-4 py-10 text-center cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-violet"
              >
                <span className="w-12 h-12 rounded-2xl bg-violet/15 border border-violet/30 flex items-center justify-center text-violet-300">
                  <Upload className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-text">
                    {isPreparing ? "Preparing media..." : "Choose a photo or video"}
                  </p>
                  <p className="font-mono text-[11px] text-muted">
                    Photos auto-resized (max 1080px) · MP4/WebM up to 20 MB &amp; 15s
                  </p>
                </div>
              </label>
            )}
          </div>
        )}

        {/* Text story panel */}
        {activeTab === "text" && (
          <div
            role="tabpanel"
            id="story-panel-text"
            aria-labelledby="story-tab-text"
            className="space-y-4"
          >
            <div
              className="rounded-2xl border border-rim p-5 min-h-[200px] flex flex-col justify-between"
              style={getStoryBackgroundStyle(background)}
            >
              <label htmlFor="story-text-input" className="sr-only">
                Story text
              </label>
              <textarea
                id="story-text-input"
                rows={4}
                maxLength={STORY_TEXT_MAX_LENGTH}
                disabled={busy}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (error) setError("");
                }}
                placeholder="Share a thought..."
                aria-invalid={error ? "true" : undefined}
                aria-describedby={errorId}
                className="w-full flex-1 resize-none bg-transparent text-center font-display text-xl font-semibold text-text placeholder:text-text/50 focus:outline-none"
              />
              <div className="flex justify-end">
                <span
                  className={`font-mono text-[11px] ${
                    text.length >= STORY_TEXT_MAX_LENGTH ? "text-corona" : "text-text/75"
                  }`}
                >
                  {text.length}/{STORY_TEXT_MAX_LENGTH}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <span className="block font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
                Background
              </span>
              <div className="flex flex-wrap items-center gap-2.5">
                {STORY_BACKGROUNDS.map((bg) => {
                  const selected = background === bg.id;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      disabled={busy}
                      onClick={() => setBackground(bg.id)}
                      aria-label={`${bg.label} background`}
                      aria-pressed={selected}
                      className={`min-w-[44px] min-h-[44px] rounded-full p-[3px] cursor-pointer transition-transform disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                        selected ? "ring-2 ring-corona scale-105 motion-reduce:transform-none" : "border border-rim"
                      }`}
                    >
                      <span
                        className="block w-full h-full rounded-full"
                        style={bg.style}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Optional caption */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="story-caption-input"
              className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted"
            >
              Caption (optional)
            </label>
            <span className="font-mono text-[11px] text-muted">
              {caption.length}/{STORY_CAPTION_MAX_LENGTH}
            </span>
          </div>
          <input
            id="story-caption-input"
            type="text"
            maxLength={STORY_CAPTION_MAX_LENGTH}
            disabled={busy}
            value={caption}
            onChange={(e) => {
              setCaption(e.target.value);
              if (error) setError("");
            }}
            placeholder="Add a short caption..."
            className="w-full min-h-[44px] rounded-xl bg-void/70 border border-rim hover:border-violet/45 px-3.5 py-2 text-sm text-text placeholder:text-muted/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          />
        </div>

        {/* Upload progress bar */}
        {isCreating && activeTab === "media" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[11px] text-muted">
              <span>Uploading story...</span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="h-2 rounded-full bg-void/80 overflow-hidden border border-rim">
              <div
                className="h-full bg-violet transition-all duration-150 motion-reduce:transition-none"
                style={{ width: `${Math.max(4, uploadProgress)}%` }}
              />
            </div>
          </div>
        )}

        {/* Error banner (danger + icon + text, never crimson) */}
        {error && (
          <p
            id={errorId}
            role="alert"
            data-story-composer-error
            className="inline-flex items-start gap-2 rounded-xl bg-danger/10 border border-danger/30 px-3 py-2.5 text-xs font-medium text-danger"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}

        {/* Visibility note */}
        <p className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted">
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Visible to your friends for 24 hours</span>
        </p>
      </div>

      {/* Footer actions */}
      <div className="px-5 py-4 border-t border-rim flex items-center justify-end gap-2.5 bg-surface">
        <Button
          type="button"
          variant="ghost"
          disabled={isCreating}
          onClick={onClose}
          className="min-h-[44px]"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          loading={isCreating}
          disabled={busy}
          className="min-h-[44px]"
        >
          {isCreating ? "Sharing..." : "Share story"}
        </Button>
      </div>
    </form>
  );
};

const StoryComposerModal = ({ isOpen, onClose }) => {
  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="story-composer-title"
      dialogClassName="m-0 sm:m-auto w-full h-dvh sm:h-auto sm:max-h-[90dvh] sm:w-[calc(100%-2rem)] sm:max-w-lg max-w-none bg-transparent p-0 border-0 text-text focus:outline-none"
      panelClassName="w-full h-full sm:h-auto flex flex-col"
    >
      <div className="bg-surface border-0 sm:border border-rim rounded-none sm:rounded-2xl w-full h-full sm:h-auto sm:max-h-[90dvh] shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-rim flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2
              id="story-composer-title"
              className="font-display text-base font-semibold text-text"
            >
              Add story
            </h2>
            <p className="text-xs text-muted">
              Share a photo, short video, or note with friends.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close story composer"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-muted hover:text-text hover:bg-void/60 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {isOpen && <StoryComposerForm onClose={onClose} />}
      </div>
    </ModalDialog>
  );
};

export default StoryComposerModal;
