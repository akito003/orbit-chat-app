import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { animate } from "animejs";
import { useChatStore } from "../store/useChatStore.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useAiStore } from "../store/useAiStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import ChatHeader from "./ChatHeader.jsx";
import MessageInput from "./MessageInput.jsx";
import MessageBubble from "./MessageBubble.jsx";
import TypingIndicator from "./TypingIndicator.jsx";
import { MessageSkeleton } from "./SkeletonLoader.jsx";
import { formatDate } from "../lib/utils.js";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";
import {
  SCROLL_STICKY_THRESHOLD_PX,
  collectAnimatedMessageKeys,
  getMessageStableKey,
  isNearBottom,
} from "../lib/chatScroll.js";
import {
  findUnreadRiftAnchor,
  getBubbleGroupPosition,
} from "../lib/chatBubbles.js";
import {
  coordinateInitialPositionAndVisibility,
  createSeenVisibilityController,
} from "../lib/seenVisibilityController.js";
import { ArrowDown, MessageSquareDashed } from "lucide-react";
import toast from "react-hot-toast";

const UnreadRiftDivider = ({ count }) => (
  <div
    data-unread-rift
    role="separator"
    aria-label={`${count} unread ${count === 1 ? "message" : "messages"}`}
    className="flex items-center gap-3 my-4 px-1"
  >
    <span className="flex-1 rift-line" aria-hidden="true" />
    <span className="shrink-0 font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-corona">
      RIFT · {count} NEW
    </span>
    <span className="flex-1 rift-line" aria-hidden="true" />
  </div>
);

const ChatContainer = () => {
  const {
    messages,
    getMessages,
    loadOlderMessages,
    hasMoreMessages,
    isMessagesLoading,
    isLoadingOlderMessages,
    selectedUser,
    typingUsers,
    setReplyingTo,
    deleteMessage,
  } = useChatStore();

  const {
    aiMessages,
    isAiLoading,
    isAiHistoryLoading,
    fetchAiHistory,
  } = useAiStore();

  const { authUser } = useAuthStore();
  const { friends } = useFriendStore();
  const reducedMotion = usePrefersReducedMotion();

  const [newMessagesConvId, setNewMessagesConvId] = useState(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [riftState, setRiftState] = useState({
    convId: null,
    resolved: false,
    anchor: null,
  });

  const hasNewMessages = Boolean(
    selectedUser?._id && newMessagesConvId === selectedUser._id
  );

  const messageEndRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const visibilityControllerRef = useRef(null);
  const initialPositionedConversationRef = useRef(null);
  const pendingPrependRestoreRef = useRef(null);
  const latestLastIdRef = useRef(null);
  const shouldStickToBottomRef = useRef(true);
  const animatedSeededConvRef = useRef(null);
  const seenMessageKeysRef = useRef(new Set());
  const prevFirstKeyRef = useRef(null);
  const prevLastKeyRef = useRef(null);
  const messageAnimsRef = useRef([]);
  const prevScrollMetaRef = useRef({
    conversationId: null,
    lastId: null,
    isAiLoading: false,
    isRecipientTyping: false,
  });

  const isAi = selectedUser?.isAi;
  const isFriend =
    !isAi &&
    Boolean(selectedUser?._id && friends.some((f) => f._id === selectedUser._id));
  const activeMessages = isAi ? aiMessages : messages;
  const isLoading = isAi ? isAiHistoryLoading : isMessagesLoading;
  const isRecipientTyping =
    !isAi && isFriend && Boolean(selectedUser?._id && typingUsers[selectedUser._id] === true);

  // Capture unread rift anchor ONCE per opened conversation before seen logic marks it read
  const currentConvId = selectedUser?._id || null;
  if (!currentConvId) {
    if (riftState.convId !== null || riftState.resolved || riftState.anchor !== null) {
      setRiftState({ convId: null, resolved: false, anchor: null });
    }
  } else if (riftState.convId !== currentConvId) {
    setRiftState({ convId: currentConvId, resolved: false, anchor: null });
  } else if (!isLoading && !riftState.resolved) {
    const anchor = findUnreadRiftAnchor(activeMessages, {
      authUserId: authUser?._id,
      isAi: Boolean(isAi),
    });
    setRiftState({ convId: currentConvId, resolved: true, anchor });
  }

  const activeRiftAnchor =
    currentConvId && riftState.convId === currentConvId ? riftState.anchor : null;

  const registerMessageVisibility = useCallback((messageId, element) => {
    visibilityControllerRef.current?.registerElement(messageId, element);
  }, []);

  const handleJumpToMessage = useCallback(
    (messageId) => {
      if (!messageId || !scrollContainerRef.current) return;
      const target = scrollContainerRef.current.querySelector(
        `[data-message-id="${messageId}"]`
      );
      if (!target) {
        toast("Original message is outside loaded history");
        return;
      }
      target.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "center",
      });
      target.classList.add("ring-2", "ring-violet", "rounded-2xl");
      setTimeout(() => {
        target.classList.remove("ring-2", "ring-violet", "rounded-2xl");
      }, 1200);
    },
    [reducedMotion]
  );

  const scrollToBottom = useCallback(() => {
    const container = scrollContainerRef.current;
    const behavior = reducedMotion ? "auto" : "smooth";
    if (container && typeof container.scrollTo === "function") {
      container.scrollTo({ top: container.scrollHeight, behavior });
    } else {
      messageEndRef.current?.scrollIntoView({ behavior });
    }
    shouldStickToBottomRef.current = true;
    setNewMessagesConvId(null);
  }, [reducedMotion]);

  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const nearBottom = isNearBottom(container, SCROLL_STICKY_THRESHOLD_PX);
    shouldStickToBottomRef.current = nearBottom;
    if (nearBottom) {
      setNewMessagesConvId(null);
    }

    if (
      isAi ||
      isLoading ||
      isLoadingOlderMessages ||
      !hasMoreMessages ||
      !selectedUser?._id
    ) {
      return;
    }
    if (initialPositionedConversationRef.current !== selectedUser._id) {
      return;
    }
    if (container.scrollTop <= 80) {
      pendingPrependRestoreRef.current = {
        conversationId: selectedUser._id,
        scrollHeight: container.scrollHeight,
        scrollTop: container.scrollTop,
      };
      loadOlderMessages();
    }
  }, [
    isAi,
    isLoading,
    isLoadingOlderMessages,
    hasMoreMessages,
    selectedUser,
    loadOlderMessages,
  ]);

  useEffect(() => {
    const controller = createSeenVisibilityController({
      getContext: () => ({
        authUserId: useAuthStore.getState().authUser?._id || null,
        selectedUser: useChatStore.getState().selectedUser,
        messages: useChatStore.getState().messages,
      }),
      onMarkSeen: (messageIds) =>
        useChatStore.getState().markMessagesSeen(messageIds),
      subscribeToSeenConfirmations: (listener) =>
        useChatStore.getState().subscribeToSeenConfirmations(listener),
      subscribeToReconnect: (onReconnect) => {
        let activeSocket = useAuthStore.getState().socket;
        const attach = (sock) => {
          if (sock && typeof sock.on === "function") {
            sock.on("connect", onReconnect);
          }
        };
        const detach = (sock) => {
          if (sock && typeof sock.off === "function") {
            sock.off("connect", onReconnect);
          }
        };

        attach(activeSocket);

        const unsubStore = useAuthStore.subscribe((state) => {
          const nextSocket = state?.socket || null;
          if (nextSocket !== activeSocket) {
            detach(activeSocket);
            activeSocket = nextSocket;
            attach(activeSocket);
          }
        });

        return () => {
          unsubStore();
          detach(activeSocket);
        };
      },
      isSocketConnected: () => {
        const socket = useAuthStore.getState().socket;
        return Boolean(socket && socket.connected !== false);
      },
    });

    visibilityControllerRef.current = controller;

    return () => {
      controller.destroy();
      if (visibilityControllerRef.current === controller) {
        visibilityControllerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const controller = visibilityControllerRef.current;
    if (!controller) return;

    if (isLoading || !selectedUser?._id) {
      initialPositionedConversationRef.current = null;
      shouldStickToBottomRef.current = true;
      controller.setConversation(null, null, { isAi: true });
      return;
    }

    if (isAi) {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
      }
      shouldStickToBottomRef.current = true;
      initialPositionedConversationRef.current = selectedUser._id;
      prevScrollMetaRef.current = {
        conversationId: selectedUser._id,
        lastId: latestLastIdRef.current,
        isAiLoading: false,
        isRecipientTyping: false,
      };
      controller.setConversation(null, null, { isAi: true });
      return;
    }

    const cleanup = coordinateInitialPositionAndVisibility({
      container: scrollContainerRef.current,
      conversationId: selectedUser._id,
      isAi: false,
      controller,
      onPositioned: (convId) => {
        shouldStickToBottomRef.current = true;
        initialPositionedConversationRef.current = convId;
        prevScrollMetaRef.current = {
          conversationId: convId,
          lastId: latestLastIdRef.current,
          isAiLoading: false,
          isRecipientTyping: false,
        };
      },
    });

    return () => {
      cleanup();
      if (initialPositionedConversationRef.current === selectedUser._id) {
        initialPositionedConversationRef.current = null;
      }
    };
  }, [selectedUser?._id, isAi, isLoading]);

  useEffect(() => {
    pendingPrependRestoreRef.current = null;
    if (selectedUser?.isAi) {
      fetchAiHistory();
    } else if (selectedUser?._id) {
      getMessages(selectedUser._id);
    }
  }, [selectedUser?._id, selectedUser?.isAi, getMessages, fetchAiHistory]);

  // Restore scroll height after older-history prepend & run one-time entrance animation on newly appended messages
  useLayoutEffect(() => {
    const lastMsg =
      activeMessages && activeMessages.length > 0
        ? activeMessages[activeMessages.length - 1]
        : null;
    latestLastIdRef.current =
      lastMsg?._id ||
      (activeMessages?.length ? String(activeMessages.length) : null);

    const container = scrollContainerRef.current;
    const pending = pendingPrependRestoreRef.current;
    let didPrependRestore = false;
    if (container && pending) {
      if (!selectedUser?._id || pending.conversationId !== selectedUser._id) {
        pendingPrependRestoreRef.current = null;
      } else if (!isLoadingOlderMessages) {
        const heightDelta = container.scrollHeight - pending.scrollHeight;
        if (heightDelta > 0) {
          container.scrollTop = pending.scrollTop + heightDelta;
        }
        pendingPrependRestoreRef.current = null;
        didPrependRestore = true;
      }
    }

    if (isLoading || !selectedUser?._id) {
      animatedSeededConvRef.current = null;
      prevFirstKeyRef.current = null;
      prevLastKeyRef.current = null;
      return;
    }

    const convId = selectedUser._id;
    const firstKey =
      activeMessages.length > 0 ? getMessageStableKey(activeMessages[0], 0) : null;
    const lastKey =
      activeMessages.length > 0
        ? getMessageStableKey(
            activeMessages[activeMessages.length - 1],
            activeMessages.length - 1
          )
        : null;

    if (animatedSeededConvRef.current !== convId) {
      animatedSeededConvRef.current = convId;
      seenMessageKeysRef.current = new Set();
      prevFirstKeyRef.current = firstKey;
      prevLastKeyRef.current = lastKey;
      collectAnimatedMessageKeys(activeMessages, seenMessageKeysRef.current, {
        isInitialLoad: true,
      });
      return;
    }

    const isPrepend =
      didPrependRestore ||
      Boolean(pendingPrependRestoreRef.current) ||
      (firstKey !== null &&
        prevFirstKeyRef.current !== null &&
        firstKey !== prevFirstKeyRef.current &&
        lastKey === prevLastKeyRef.current);

    const newlyAnimated = collectAnimatedMessageKeys(
      activeMessages,
      seenMessageKeysRef.current,
      { isInitialLoad: false, isPrepend }
    );
    prevFirstKeyRef.current = firstKey;
    prevLastKeyRef.current = lastKey;

    if (reducedMotion || !container || newlyAnimated.size === 0) return;

    const nodes = container.querySelectorAll("[data-message-key]");
    for (const node of nodes) {
      const key = node.getAttribute("data-message-key");
      if (!key || !newlyAnimated.has(key)) continue;
      node.style.opacity = "0";
      node.style.transform = "translate3d(0, 8px, 0)";
      const anim = animate(node, {
        opacity: [0, 1],
        translateY: [8, 0],
        duration: 240,
        ease: "outQuart",
        onComplete: () => {
          node.style.opacity = "";
          node.style.transform = "";
        },
      });
      messageAnimsRef.current.push(anim);
    }
  }, [activeMessages, selectedUser?._id, isLoading, isLoadingOlderMessages, reducedMotion]);

  useEffect(() => {
    const anims = messageAnimsRef.current;
    return () => {
      for (const anim of anims) {
        anim?.cancel?.();
      }
      anims.length = 0;
    };
  }, []);

  useEffect(() => {
    if (isLoading || !selectedUser?._id) return;
    if (initialPositionedConversationRef.current !== selectedUser._id) {
      return;
    }

    const convId = selectedUser._id;
    const lastMsg =
      activeMessages && activeMessages.length > 0
        ? activeMessages[activeMessages.length - 1]
        : null;
    const lastId = lastMsg
      ? getMessageStableKey(lastMsg, activeMessages.length - 1)
      : null;
    const prev = prevScrollMetaRef.current;

    const isSameConv = prev.conversationId === convId;
    const appendedAtBottom =
      isSameConv && lastId !== null && lastId !== prev.lastId;
    const lastMessageIsOwn = isAi
      ? lastMsg?.role === "user"
      : Boolean(lastMsg?.senderId && lastMsg.senderId === authUser?._id);
    const typingStarted =
      isSameConv &&
      ((isAiLoading && !prev.isAiLoading) ||
        (isRecipientTyping && !prev.isRecipientTyping));

    prevScrollMetaRef.current = {
      conversationId: convId,
      lastId,
      isAiLoading,
      isRecipientTyping,
    };

    const shouldAnnounceIncoming = appendedAtBottom && !lastMessageIsOwn && lastMsg;
    const announcementText = shouldAnnounceIncoming
      ? `New message from ${selectedUser.fullName}: ${
          lastMsg.content || lastMsg.text || (lastMsg.image ? "Photo" : lastMsg.video ? "Video" : "Message")
        }`
      : null;

    const shouldScrollForAppend =
      appendedAtBottom && (lastMessageIsOwn || shouldStickToBottomRef.current);
    const shouldScrollForTyping =
      typingStarted && shouldStickToBottomRef.current;

    if (shouldScrollForAppend || shouldScrollForTyping) {
      const container = scrollContainerRef.current;
      const behavior = reducedMotion ? "auto" : "smooth";
      if (container && typeof container.scrollTo === "function") {
        container.scrollTo({ top: container.scrollHeight, behavior });
      } else {
        messageEndRef.current?.scrollIntoView({ behavior });
      }
      shouldStickToBottomRef.current = true;
      const raf = requestAnimationFrame(() => {
        setNewMessagesConvId(null);
        if (announcementText) setLiveAnnouncement(announcementText);
      });
      return () => cancelAnimationFrame(raf);
    }

    if (appendedAtBottom && !lastMessageIsOwn) {
      const raf = requestAnimationFrame(() => {
        setNewMessagesConvId(convId);
        if (announcementText) setLiveAnnouncement(announcementText);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [
    activeMessages,
    authUser?._id,
    isAi,
    isAiLoading,
    isRecipientTyping,
    isLoading,
    reducedMotion,
    selectedUser?._id,
    selectedUser?.fullName,
  ]);

  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col overflow-auto bg-void/30">
        <ChatHeader />
        <MessageSkeleton />
        <MessageInput />
      </div>
    );
  }

  // Group messages by date
  let lastDate = null;

  return (
    <div className="relative flex-1 flex flex-col overflow-hidden bg-void/30">
      <ChatHeader />

      {/* Dedicated polite live region that announces ONLY new incoming messages */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div
        ref={scrollContainerRef}
        role="log"
        aria-label={`Messages with ${selectedUser?.fullName || "contact"}`}
        aria-live="off"
        data-chat-scroll
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 pt-4 pb-6 scrollbar-thin scrollbar-thumb-rim"
      >
        {!isAi && isLoadingOlderMessages && (
          <div className="flex justify-center py-2">
            <span className="text-xs font-mono text-muted">
              Loading older messages...
            </span>
          </div>
        )}
        {activeMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 text-muted">
            <div className="w-12 h-12 rounded-2xl bg-surface border border-rim flex items-center justify-center mb-3">
              <MessageSquareDashed className="w-6 h-6 text-muted" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-text">No messages yet</p>
            <p className="text-xs text-muted mt-1 max-w-xs">
              {isAi
                ? "Send a message to start the conversation."
                : isFriend
                ? `Say hello to ${selectedUser.fullName} to start this conversation!`
                : "Connect as friends to start messaging."}
            </p>
          </div>
        ) : (
          activeMessages.map((message, idx) => {
            const stableKey = getMessageStableKey(message, idx);
            const isOwn = isAi
              ? message.role === "user"
              : message.senderId === authUser._id;
            const messageDate = formatDate(message.createdAt);
            const showDateHeader = messageDate !== lastDate;
            if (showDateHeader) {
              lastDate = messageDate;
            }
            const groupPosition = getBubbleGroupPosition(activeMessages, idx, {
              isAi: Boolean(isAi),
            });
            const showRiftAbove =
              Boolean(activeRiftAnchor) &&
              stableKey === activeRiftAnchor.messageKey;

            return (
              <React.Fragment key={stableKey || idx}>
                {showDateHeader && (
                  <div className="flex justify-center my-4">
                    <span className="px-3 py-1 rounded-full bg-surface/90 border border-rim text-[11px] font-mono font-medium text-muted uppercase tracking-wider">
                      {messageDate}
                    </span>
                  </div>
                )}
                {showRiftAbove && (
                  <UnreadRiftDivider count={activeRiftAnchor.count} />
                )}
                <div data-message-key={stableKey || undefined}>
                  <MessageBubble
                    message={message}
                    isOwn={isOwn}
                    selectedUser={selectedUser}
                    groupPosition={groupPosition}
                    authUserId={authUser?._id || null}
                    isAi={Boolean(isAi)}
                    onReply={!isAi ? setReplyingTo : undefined}
                    onDelete={!isAi ? deleteMessage : undefined}
                    onJumpToMessage={!isAi ? handleJumpToMessage : undefined}
                    onRegisterVisibility={
                      !isAi && !isOwn && message.type !== "call" && !message.deletedAt
                        ? registerMessageVisibility
                        : undefined
                    }
                  />
                </div>
              </React.Fragment>
            );
          })
        )}

        <TypingIndicator
          show={Boolean(isAi && isAiLoading)}
          variant="ai"
          user={selectedUser}
        />
        <TypingIndicator
          show={isRecipientTyping}
          variant="friend"
          user={selectedUser}
        />

        <div ref={messageEndRef} />
      </div>

      {hasNewMessages && (
        <button
          type="button"
          onClick={scrollToBottom}
          data-new-messages-chip
          className="motion-enter-rise absolute bottom-24 left-1/2 -translate-x-1/2 z-20 inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-violet-button hover:bg-violet text-white px-4 py-1.5 text-xs font-mono font-medium shadow-hard border border-violet/40 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet transition-colors"
        >
          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
          <span>New messages</span>
        </button>
      )}

      <MessageInput />
    </div>
  );
};

export default ChatContainer;
