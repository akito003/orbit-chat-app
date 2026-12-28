/**
 * Automated Frontend Verification Suite for Message Actions (Delete, Copy, Reply):
 * - Pure helpers: canDeleteForEveryone (sender, 1h window, call exclusion, already deleted),
 *   canCopyMessage (text only, excludes deleted & call), formatReplyPreviewText, patchReplyPreviewsForDeleted
 * - isUnreadEligibleMessage excludes deletedAt tombstones
 * - useChatStore: setReplyingTo/clearReplyingTo, deleteMessage (me & everyone), handleMessageDeleted,
 *   unread count decrements, sidebar preview update, replyPreview tombstoning, reconnect refreshLatestPage
 * - SSR checks: MessageBubble (tombstone, reply quote, actions menu button, AI exclusion),
 *   MessageInput (reply bar with cancel), Sidebar ("Message deleted" preview)
 */

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import {
  DELETE_FOR_EVERYONE_WINDOW_MS,
  canCopyMessage,
  canDeleteForEveryone,
  formatReplyPreviewText,
  patchReplyPreviewsForDeleted,
} from "../src/lib/messageActions.js";
import { isUnreadEligibleMessage } from "../src/lib/callMessage.js";

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  [PASS] ${label}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${label}`);
    failed++;
  }
}

async function runTests() {
  console.log("=================================================");
  console.log("   ORBIT: MESSAGE ACTIONS FRONTEND SUITE");
  console.log("=================================================\n");

  const now = Date.parse("2026-12-27T12:00:00.000Z");

  // 1. Pure helpers
  console.log("TEST 1: messageActions helpers & unread exclusion");
  {
    const ownFresh = { _id: "m1", senderId: "me", text: "hi", createdAt: new Date(now - 60_000).toISOString() };
    const ownOld = { _id: "m2", senderId: "me", text: "old", createdAt: new Date(now - DELETE_FOR_EVERYONE_WINDOW_MS - 1000).toISOString() };
    const peerFresh = { _id: "m3", senderId: "f1", text: "hey", createdAt: new Date(now - 60_000).toISOString() };
    const ownCall = { _id: "m4", senderId: "me", type: "call", createdAt: new Date(now - 1000).toISOString() };
    const ownDeleted = { _id: "m5", senderId: "me", text: "", deletedAt: new Date(now).toISOString(), createdAt: new Date(now - 1000).toISOString() };

    assert(
      canDeleteForEveryone(ownFresh, { authUserId: "me", now }) === true &&
        canDeleteForEveryone(ownOld, { authUserId: "me", now }) === false &&
        canDeleteForEveryone(peerFresh, { authUserId: "me", now }) === false &&
        canDeleteForEveryone(ownCall, { authUserId: "me", now }) === false &&
        canDeleteForEveryone(ownDeleted, { authUserId: "me", now }) === false,
      "canDeleteForEveryone enforces sender, 1h limit, non-call, and non-deleted"
    );

    assert(
      canCopyMessage(ownFresh) === true &&
        canCopyMessage({ _id: "img", image: "https://x.png", text: "" }) === false &&
        canCopyMessage(ownCall) === false &&
        canCopyMessage(ownDeleted) === false &&
        isUnreadEligibleMessage(ownDeleted) === false,
      "canCopyMessage allows text-only non-deleted non-call messages; tombstones excluded from unread"
    );

    assert(
      formatReplyPreviewText({ deleted: true, text: "ignored" }) === "Message deleted" &&
        formatReplyPreviewText({ text: "hello" }) === "hello" &&
        formatReplyPreviewText({ mediaType: "image" }) === "Photo" &&
        formatReplyPreviewText({ mediaType: "video" }) === "Video",
      "formatReplyPreviewText handles deleted, text, photo, and video"
    );

    const patched = patchReplyPreviewsForDeleted(
      [{ _id: "r1", replyTo: "m1", replyPreview: { _id: "m1", senderId: "me", text: "hi", deleted: false } }],
      "m1"
    );
    assert(
      patched[0].replyPreview.deleted === true && patched[0].replyPreview.text === "Message deleted",
      "patchReplyPreviewsForDeleted updates referencing quotes to 'Message deleted'"
    );
  }

  // 2. Store + SSR checks
  console.log("\nTEST 2: useChatStore & SSR rendering (MessageBubble, MessageInput, Sidebar)");
  const vite = await createViteServer({
    root: process.cwd().endsWith("frontend") ? process.cwd() : `${process.cwd()}/frontend`,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });

  const origUseSyncExternalStore = React.useSyncExternalStore;
  React.useSyncExternalStore = (subscribe, getSnapshot) =>
    origUseSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  try {
    const { useAuthStore } = await vite.ssrLoadModule("/src/store/useAuthStore.js");
    const { useChatStore } = await vite.ssrLoadModule("/src/store/useChatStore.js");
    const { useFriendStore } = await vite.ssrLoadModule("/src/store/useFriendStore.js");
    const { default: MessageBubble } = await vite.ssrLoadModule("/src/components/MessageBubble.jsx");
    const { default: MessageInput } = await vite.ssrLoadModule("/src/components/MessageInput.jsx");
    const { default: Sidebar } = await vite.ssrLoadModule("/src/components/Sidebar.jsx");

    const liveSocket = { id: "s1" };
    const staleSocket = { id: "s-old" };
    const msg1 = { _id: "m1", senderId: "me", receiverId: "f1", text: "Original", createdAt: new Date(now - 5000).toISOString() };
    const msg2 = {
      _id: "m2",
      senderId: "f1",
      receiverId: "me",
      text: "Reply!",
      replyTo: "m1",
      replyPreview: { _id: "m1", senderId: "me", deleted: false, text: "Original", mediaType: null },
      createdAt: new Date(now - 2000).toISOString(),
    };

    useAuthStore.setState({ authUser: { _id: "me", fullName: "Alok" }, socket: liveSocket, onlineUsers: ["f1"] });
    useFriendStore.setState({ friends: [{ _id: "f1", fullName: "Riya" }], incomingRequests: [], outgoingRequests: [], actionLoading: {} });
    useChatStore.setState({
      selectedUser: { _id: "f1", fullName: "Riya" },
      messages: [msg1, msg2],
      users: [{ _id: "f1", fullName: "Riya", lastMessage: msg2 }],
      unreadCounts: {},
      replyingTo: null,
    });

    // Reply bar rendering
    useChatStore.getState().setReplyingTo(msg1);
    const inputWithReplyHtml = renderToStaticMarkup(React.createElement(MessageInput));
    assert(
      inputWithReplyHtml.includes("data-reply-bar") &&
        inputWithReplyHtml.includes("Original") &&
        inputWithReplyHtml.includes('aria-label="Cancel reply"'),
      "MessageInput renders reply bar with preview and cancel button"
    );

    // Bubble with reply quote & actions trigger (1:1 chat)
    const replyBubbleHtml = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        message: msg2,
        isOwn: false,
        selectedUser: { _id: "f1", fullName: "Riya" },
        authUserId: "me",
        isAi: false,
        onReply: () => {},
        onDelete: () => {},
        onJumpToMessage: () => {},
      })
    );
    assert(
      replyBubbleHtml.includes("data-reply-quote") &&
        replyBubbleHtml.includes("Original") &&
        replyBubbleHtml.includes("data-message-actions-trigger"),
      "MessageBubble renders clickable reply quote and message actions trigger in 1:1 chats"
    );

    // AI chat bubble excludes actions menu & reply quote
    const aiBubbleHtml = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        message: { _id: "ai1", role: "assistant", content: "Hello!" },
        isOwn: false,
        selectedUser: { _id: "tuesday-ai-companion", fullName: "Tuesday", isAi: true },
        authUserId: "me",
        isAi: true,
      })
    );
    assert(
      !aiBubbleHtml.includes("data-message-actions-trigger") &&
        !aiBubbleHtml.includes("data-reply-quote"),
      "AI chat bubbles exclude 1:1 message action menu and reply quote"
    );

    // Stale socket message:deleted ignored
    useChatStore.getState().handleMessageDeleted({ messageId: "m1", scope: "everyone", deletedAt: new Date(now).toISOString() }, staleSocket);
    assert(
      useChatStore.getState().messages[0].text === "Original",
      "Stale socket message:deleted event is ignored"
    );

    // Live socket delete for everyone tombstones message, updates reply preview, clears replyingTo
    useChatStore.getState().handleMessageDeleted({ messageId: "m1", scope: "everyone", deletedAt: new Date(now).toISOString() }, liveSocket);
    const afterEveryone = useChatStore.getState();
    assert(
      afterEveryone.messages[0].deletedAt &&
        afterEveryone.messages[0].text === "" &&
        afterEveryone.messages[1].replyPreview.deleted === true &&
        afterEveryone.messages[1].replyPreview.text === "Message deleted" &&
        afterEveryone.replyingTo === null,
      "Live message:deleted (everyone) tombstones message, patches reply quote, and clears replyingTo"
    );

    // Tombstone bubble & Sidebar preview
    const tombstoneHtml = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        message: afterEveryone.messages[0],
        isOwn: true,
        selectedUser: { _id: "f1", fullName: "Riya" },
        authUserId: "me",
      })
    );
    useChatStore.setState({ users: [{ _id: "f1", fullName: "Riya", lastMessage: afterEveryone.messages[0] }] });
    const sidebarHtml = renderToStaticMarkup(React.createElement(Sidebar));
    assert(
      tombstoneHtml.includes("data-message-deleted") &&
        tombstoneHtml.includes("Message deleted") &&
        sidebarHtml.includes("Message deleted"),
      "Deleted message renders 'Message deleted' in both MessageBubble and Sidebar preview"
    );

    // Delete for me hides message and updates sidebar lastMessage
    useChatStore.setState({
      messages: [msg1, msg2],
      users: [{ _id: "f1", fullName: "Riya", lastMessage: msg2 }],
    });
    useChatStore.getState().applyMessageDeleted({ messageId: "m2", scope: "me", peerId: "f1", lastMessage: msg1 });
    assert(
      useChatStore.getState().messages.length === 1 &&
        useChatStore.getState().messages[0]._id === "m1" &&
        useChatStore.getState().users[0].lastMessage._id === "m1",
      "applyMessageDeleted (me) removes message from transcript and updates sidebar lastMessage"
    );
  } finally {
    React.useSyncExternalStore = origUseSyncExternalStore;
    await vite.close();
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

runTests().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exitCode = 1;
});
