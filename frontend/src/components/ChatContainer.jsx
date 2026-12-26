import React, { useCallback, useEffect, useLayoutEffect, useRef } from "react";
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
import { prefersReducedMotion } from "../lib/motion.js";
import {
  coordinateInitialPositionAndVisibility,
  createSeenVisibilityController,
} from "../lib/seenVisibilityController.js";
import { MessageSquareDashed } from "lucide-react";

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
  } = useChatStore();

  const {
    aiMessages,
    isAiLoading,
    isAiHistoryLoading,
    fetchAiHistory,
  } = useAiStore();

  const { authUser } = useAuthStore();
  const { friends } = useFriendStore();
  const messageEndRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const visibilityControllerRef = useRef(null);
  const initialPositionedConversationRef = useRef(null);
  const pendingPrependRestoreRef = useRef(null);
  const latestLastIdRef = useRef(null);
  const shouldStickToBottomRef = useRef(true);
  const prevScrollMetaRef = useRef({
    conversationId: null,
    lastId: null,
    isAiLoading: false,
    isRecipientTyping: false,
  });

  const isAi = selectedUser?.isAi;
  const isFriend = !isAi && Boolean(selectedUser?._id && friends.some((f) => f._id === selectedUser._id));
  const activeMessages = isAi ? aiMessages : messages;
  const isLoading = isAi ? isAiHistoryLoading : isMessagesLoading;
  const isRecipientTyping =
    !isAi && isFriend && Boolean(selectedUser?._id && typingUsers[selectedUser._id] === true);

  const registerMessageVisibility = useCallback((messageId, element) => {
    visibilityControllerRef.current?.registerElement(messageId, element);
  }, []);

  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    shouldStickToBottomRef.current = distanceFromBottom <= 96;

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
  }, [
    selectedUser?._id,
    selectedUser?.isAi,
    getMessages,
    fetchAiHistory,
  ]);

  useLayoutEffect(() => {
    const lastMsg =
      activeMessages && activeMessages.length > 0
        ? activeMessages[activeMessages.length - 1]
        : null;
    latestLastIdRef.current =
      lastMsg?._id || (activeMessages?.length ? String(activeMessages.length) : null);

    const container = scrollContainerRef.current;
    const pending = pendingPrependRestoreRef.current;
    if (!container || !pending) return;

    if (!selectedUser?._id || pending.conversationId !== selectedUser._id) {
      pendingPrependRestoreRef.current = null;
      return;
    }

    if (!isLoadingOlderMessages) {
      const heightDelta = container.scrollHeight - pending.scrollHeight;
      if (heightDelta > 0) {
        container.scrollTop = pending.scrollTop + heightDelta;
      }
      pendingPrependRestoreRef.current = null;
    }
  }, [activeMessages, selectedUser?._id, isLoadingOlderMessages]);

  useEffect(() => {
    if (isLoading || !selectedUser?._id) return;
    if (initialPositionedConversationRef.current !== selectedUser._id) {
      return;
    }

    const lastMsg =
      activeMessages && activeMessages.length > 0
        ? activeMessages[activeMessages.length - 1]
        : null;
    const lastId = lastMsg?._id || (activeMessages?.length ? String(activeMessages.length) : null);
    const prev = prevScrollMetaRef.current;

    const isSameConv = prev.conversationId === selectedUser._id;
    const appendedAtBottom = isSameConv && lastId !== null && lastId !== prev.lastId;
    const lastMessageIsOwn = isAi
      ? lastMsg?.role === "user"
      : Boolean(lastMsg?.senderId && lastMsg.senderId === authUser?._id);
    const typingStarted =
      isSameConv &&
      ((isAiLoading && !prev.isAiLoading) || (isRecipientTyping && !prev.isRecipientTyping));

    prevScrollMetaRef.current = {
      conversationId: selectedUser._id,
      lastId,
      isAiLoading,
      isRecipientTyping,
    };

    const shouldScrollForAppend =
      appendedAtBottom &&
      (lastMessageIsOwn || shouldStickToBottomRef.current);
    const shouldScrollForTyping =
      typingStarted && shouldStickToBottomRef.current;

    if (shouldScrollForAppend || shouldScrollForTyping) {
      const container = scrollContainerRef.current;
      const behavior = prefersReducedMotion() ? "auto" : "smooth";
      if (container && typeof container.scrollTo === "function") {
        container.scrollTo({ top: container.scrollHeight, behavior });
      } else {
        messageEndRef.current?.scrollIntoView({ behavior });
      }
      shouldStickToBottomRef.current = true;
    }
  }, [
    activeMessages,
    authUser?._id,
    isAi,
    isAiLoading,
    isRecipientTyping,
    isLoading,
    selectedUser?._id,
  ]);

  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col overflow-auto bg-zinc-950/20">
        <ChatHeader />
        <MessageSkeleton />
        <MessageInput />
      </div>
    );
  }

  // Group messages by date
  let lastDate = null;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-zinc-950/20">
      <ChatHeader />

      <div
        ref={scrollContainerRef}
        data-chat-scroll
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-4 space-y-2 scrollbar-thin scrollbar-thumb-zinc-800"
      >
        {!isAi && isLoadingOlderMessages && (
          <div className="flex justify-center py-2">
            <span className="text-xs text-zinc-500">Loading older messages...</span>
          </div>
        )}
        {activeMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 text-zinc-500">
            <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-3">
              <MessageSquareDashed className="w-6 h-6 text-zinc-400" />
            </div>
            <p className="text-sm font-medium text-zinc-300">
              No messages yet
            </p>
            <p className="text-xs text-zinc-500 mt-1 max-w-xs">
              {isAi
                ? "Send a message to start the conversation."
                : isFriend
                ? `Say hello to ${selectedUser.fullName} to start this conversation!`
                : "Connect as friends to start messaging."}
            </p>
          </div>
        ) : (
          activeMessages.map((message, idx) => {
            const isOwn = isAi
              ? message.role === "user"
              : message.senderId === authUser._id;
            const messageDate = formatDate(message.createdAt);
            const showDateHeader = messageDate !== lastDate;
            if (showDateHeader) {
              lastDate = messageDate;
            }

            return (
              <React.Fragment key={message._id || idx}>
                {showDateHeader && (
                  <div className="flex justify-center my-4">
                    <span className="px-3 py-1 rounded-full bg-zinc-900/80 border border-zinc-800 text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                      {messageDate}
                    </span>
                  </div>
                )}
                <MessageBubble
                  message={message}
                  isOwn={isOwn}
                  selectedUser={selectedUser}
                  animateOnMount={idx === activeMessages.length - 1}
                  onRegisterVisibility={
                    !isAi && !isOwn && message.type !== "call"
                      ? registerMessageVisibility
                      : undefined
                  }
                />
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

      <MessageInput />
    </div>
  );
};

export default ChatContainer;
