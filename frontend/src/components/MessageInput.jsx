import { useEffect, useRef, useState } from "react";
import { useChatStore } from "../store/useChatStore.js";
import { useAiStore } from "../store/useAiStore.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { uploadMessageMedia } from "../lib/cloudinaryUpload.js";
import { createTypingController } from "../lib/typingController.js";
import { formatReplyPreviewText } from "../lib/messageActions.js";
import {
  computeComposerHeight,
  shouldSendOnKeyDown,
} from "../lib/messageInput.js";
import { Check, Clock, CornerUpLeft, Image, Loader2, Lock, Send, UserPlus, X } from "lucide-react";
import toast from "react-hot-toast";

const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const SUPPORTED_VIDEO_TYPES = ["video/mp4", "video/webm"];

const MessageInput = () => {
  const [text, setText] = useState("");
  const [mediaPreview, setMediaPreview] = useState(null);
  const [mediaType, setMediaType] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadedMedia, setUploadedMedia] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [isSending, setIsSending] = useState(false);
  const [isMultiline, setIsMultiline] = useState(false);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const { sendMessage, selectedUser, replyingTo, clearReplyingTo } = useChatStore();
  const authUser = useAuthStore((s) => s.authUser);
  const { sendAiMessage, isAiLoading } = useAiStore();
  const {
    friends,
    incomingRequests,
    outgoingRequests,
    sendFriendRequest,
    respondToFriendRequest,
    cancelFriendRequest,
    actionLoading,
  } = useFriendStore();

  const isAi = selectedUser?.isAi;
  const isFriend =
    !isAi && Boolean(selectedUser?._id && friends.some((f) => f._id === selectedUser._id));
  const incomingReq = !isAi
    ? incomingRequests.find((r) => r.user?._id === selectedUser?._id)
    : null;
  const outgoingReq = !isAi
    ? outgoingRequests.find((r) => r.user?._id === selectedUser?._id)
    : null;
  const typingControllerRef = useRef(null);

  useEffect(() => {
    const controller = createTypingController({
      emitStart: (receiverId) => {
        const socket = useAuthStore.getState().socket;
        if (socket?.connected) {
          socket.emit("typing:start", { receiverId });
        }
      },
      emitStop: (receiverId) => {
        const socket = useAuthStore.getState().socket;
        if (socket?.connected) {
          socket.emit("typing:stop", { receiverId });
        }
      },
    });
    typingControllerRef.current = controller;

    return () => {
      controller.destroy();
      typingControllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    typingControllerRef.current?.setConversation({
      receiverId: isFriend ? selectedUser?._id || null : null,
      isAi: Boolean(isAi || !isFriend),
    });
  }, [selectedUser?._id, isAi, isFriend]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const { heightPx, isScrollable } = computeComposerHeight(el.scrollHeight);
    el.style.height = `${heightPx}px`;
    el.style.overflowY = isScrollable ? "auto" : "hidden";
  }, [text]);

  useEffect(() => {
    return () => {
      if (mediaPreview && mediaPreview.startsWith("blob:")) {
        URL.revokeObjectURL(mediaPreview);
      }
    };
  }, [mediaPreview]);

  const handleMediaChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const isImage = file.type.startsWith("image/");
    const isSupportedVideo = SUPPORTED_VIDEO_TYPES.includes(file.type);

    if (!isImage && !isSupportedVideo) {
      if (file.type.startsWith("video/")) {
        toast.error("Only MP4 and WebM videos are supported");
      } else {
        toast.error("Please select an image or MP4/WebM video file");
      }
      return;
    }

    if (isImage && file.size > MAX_IMAGE_SIZE_BYTES) {
      toast.error("Image size must be less than 10MB");
      return;
    }

    if (isSupportedVideo && file.size > MAX_VIDEO_SIZE_BYTES) {
      toast.error("Video size must be less than 50MB");
      return;
    }

    if (mediaPreview && mediaPreview.startsWith("blob:")) {
      URL.revokeObjectURL(mediaPreview);
    }

    setSelectedFile(file);
    setMediaType(isSupportedVideo ? "video" : "image");
    setUploadedMedia(null);
    setUploadProgress(null);
    setMediaPreview(URL.createObjectURL(file));
  };

  const removeMedia = () => {
    if (mediaPreview && mediaPreview.startsWith("blob:")) {
      URL.revokeObjectURL(mediaPreview);
    }
    setMediaPreview(null);
    setMediaType(null);
    setSelectedFile(null);
    setUploadedMedia(null);
    setUploadProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (!text.trim() && !selectedFile && !uploadedMedia) return;
    if (isSending) return;

    try {
      setIsSending(true);
      if (isAi) {
        await sendAiMessage(text.trim());
      } else {
        if (!isFriend) {
          toast.error("You can only send messages to accepted friends.");
          return;
        }
        typingControllerRef.current?.stop();
        let mediaPayload =
          uploadedMedia && uploadedMedia.receiverId === selectedUser._id
            ? {
                uploadId: uploadedMedia.uploadId,
                publicId: uploadedMedia.publicId,
                version: uploadedMedia.version,
                signature: uploadedMedia.signature,
                resourceType: uploadedMedia.resourceType,
              }
            : null;
        if (selectedFile && !mediaPayload) {
          const targetResourceType = mediaType || "image";
          if (targetResourceType === "video") {
            setUploadProgress(0);
          }
          const uploaded = await uploadMessageMedia(selectedFile, {
            resourceType: targetResourceType,
            receiverId: selectedUser._id,
            onProgress:
              targetResourceType === "video"
                ? (pct) => setUploadProgress(pct)
                : undefined,
          });
          mediaPayload = {
            uploadId: uploaded.uploadId,
            publicId: uploaded.publicId,
            version: uploaded.version,
            signature: uploaded.signature,
            resourceType: uploaded.resourceType,
          };
          setUploadedMedia({ ...mediaPayload, receiverId: selectedUser._id });
          setUploadProgress(null);
        }

        await sendMessage({
          text: text.trim(),
          ...(mediaPayload ? { media: mediaPayload } : {}),
        });
      }

      // Clear form only on successful delivery
      setText("");
      setIsMultiline(false);
      if (textareaRef.current) {
        textareaRef.current.style.height = "";
        textareaRef.current.style.overflowY = "hidden";
      }
      if (mediaPreview && mediaPreview.startsWith("blob:")) {
        URL.revokeObjectURL(mediaPreview);
      }
      setMediaPreview(null);
      setMediaType(null);
      setSelectedFile(null);
      setUploadedMedia(null);
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (error) {
      setUploadProgress(null);
      const errMsg = error?.response?.data?.message || error?.message;
      if (errMsg && !error?.response) {
        toast.error(errMsg);
      }
      console.error("Failed to send message; preserving draft for retry:", error);
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e) => {
    if (shouldSendOnKeyDown(e)) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const isActionBusy = Boolean(
    selectedUser?._id &&
      (actionLoading[`send:${selectedUser._id}`] ||
        actionLoading[`cancel:${selectedUser._id}`] ||
        (incomingReq && actionLoading[`respond:${incomingReq.requestId || incomingReq._id}`]))
  );

  if (!isAi && selectedUser && !isFriend) {
    return (
      <div className="px-3 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] w-full shrink-0">
        <div className="glass flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl text-xs">
          <div className="flex items-center gap-2.5 text-muted">
            <Lock className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
            <span>
              You must be friends with{" "}
              <span className="text-text font-medium">{selectedUser.fullName}</span> to send
              new messages or media.
            </span>
          </div>

          <div className="shrink-0 flex items-center gap-2">
            {incomingReq ? (
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() =>
                  respondToFriendRequest(incomingReq.requestId || incomingReq._id, "accept")
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-success hover:bg-success/90 text-void font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success"
              >
                {isActionBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Accept Request</span>
              </button>
            ) : outgoingReq ? (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-void/70 border border-rim text-text font-medium">
                  <Clock className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                  <span>Request Sent</span>
                </span>
                <button
                  type="button"
                  disabled={isActionBusy}
                  onClick={() => cancelFriendRequest(selectedUser._id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-full bg-void/70 hover:bg-void border border-rim text-text font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => sendFriendRequest(selectedUser._id)}
                className="inline-flex min-h-[40px] items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-violet-button hover:bg-violet text-white font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              >
                {isActionBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Add Friend</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-composer-dock
      className="px-3 pt-1.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] w-full shrink-0"
    >
      {/* Reply bar above composer */}
      {!isAi && replyingTo && (
        <div
          data-reply-bar
          className="mb-1.5 glass rounded-2xl px-3 py-2 flex items-center justify-between gap-2 border-l-2 border-l-violet"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CornerUpLeft className="w-4 h-4 text-violet-300 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-wider text-violet-300 truncate">
                Replying to{" "}
                {replyingTo.senderId === authUser?._id
                  ? "You"
                  : selectedUser?.fullName || "Contact"}
              </p>
              <p className="text-xs text-muted truncate">
                {formatReplyPreviewText(replyingTo)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={clearReplyingTo}
            aria-label="Cancel reply"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-muted hover:text-text hover:bg-surface/80 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Floating glass pill dock */}
      <div
        className={`glass px-2 py-1.5 shadow-xl ${
          mediaPreview || isMultiline ? "rounded-3xl" : "rounded-full"
        }`}
      >
        {/* Media preview */}
        {mediaPreview && (
          <div className="motion-enter-rise px-2 pt-1.5 pb-2.5 flex items-center gap-3">
            <div className="relative">
              {mediaType === "video" ? (
                <video
                  src={mediaPreview}
                  controls
                  muted
                  playsInline
                  className="w-28 h-20 object-cover rounded-2xl border border-rim shadow-md bg-void"
                />
              ) : (
                <img
                  src={mediaPreview}
                  alt="Preview"
                  className="w-16 h-16 object-cover rounded-2xl border border-rim shadow-md"
                />
              )}
              <button
                onClick={removeMedia}
                disabled={isSending}
                className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-surface hover:bg-danger/20 hover:text-danger text-text flex items-center justify-center border border-rim transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                type="button"
                aria-label="Remove attachment"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
            {uploadProgress !== null && (
              <div className="flex-1 max-w-xs space-y-1">
                <div className="flex justify-between text-[11px] text-muted font-mono">
                  <span>Uploading video...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="w-full h-1.5 bg-void/70 border border-rim rounded-full overflow-hidden">
                  <div
                    className="h-full w-full origin-left bg-violet transition-transform duration-150"
                    style={{
                      transform: `scaleX(${Math.min(
                        100,
                        Math.max(0, uploadProgress)
                      ) / 100})`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Input row */}
        <form onSubmit={handleSendMessage} className="flex items-end gap-1.5">
          {!isAi && (
            <>
              <input
                type="file"
                accept="image/*,video/mp4,video/webm"
                className="hidden"
                ref={fileInputRef}
                onChange={handleMediaChange}
              />

              <button
                type="button"
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-[color,background-color,transform] duration-200 active:scale-95 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                  mediaPreview
                    ? "text-success bg-success/15"
                    : "text-muted hover:text-text hover:bg-surface/80"
                }`}
                onClick={() => fileInputRef.current?.click()}
                title="Attach image or video"
                aria-label="Attach image or video"
              >
                <Image className="w-5 h-5" aria-hidden="true" />
              </button>
            </>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            maxLength={isAi ? 2000 : 4000}
            aria-label={isAi ? "Message Tuesday" : "Message"}
            className="flex-1 min-w-0 max-h-[120px] resize-none overflow-y-hidden bg-transparent text-text px-3 py-2.5 text-sm leading-5 focus:outline-none placeholder:text-muted/75"
            placeholder={isAi ? "Message Tuesday..." : "Type a message..."}
            value={text}
            onChange={(e) => {
              const nextValue = e.target.value;
              setText(nextValue);
              setIsMultiline(nextValue.includes("\n"));
              typingControllerRef.current?.onTextChange(nextValue);
            }}
            onKeyDown={handleKeyDown}
          />

          <button
            type="submit"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-violet-button hover:bg-violet text-white rounded-full shadow-sm disabled:opacity-45 disabled:cursor-not-allowed transition-[background-color,transform] duration-200 active:scale-95 disabled:active:scale-100 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            disabled={(!text.trim() && !mediaPreview) || isSending || (isAi && isAiLoading)}
            title="Send message"
            aria-label="Send message"
          >
            {isSending || (isAi && isAiLoading) ? (
              <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <Send className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
};

export default MessageInput;
