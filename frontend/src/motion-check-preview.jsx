import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "react-hot-toast";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";
import HomePage from "./pages/HomePage.jsx";
import { axiosInstance } from "./lib/axios.js";
import { useAuthStore } from "./store/useAuthStore.js";
import { useChatStore } from "./store/useChatStore.js";
import { useFriendStore } from "./store/useFriendStore.js";
import { useAiStore } from "./store/useAiStore.js";

const hexId = (prefix, n) =>
  `${prefix}${Number(n).toString(16).padStart(12, "0")}`.slice(-24);

const me = hexId("650000000000", 10);
const friendNames = ["Maya Chen", "Theo Park", "Nora Singh", "Eli Brooks", "Ava Stone", "Leo Reed"];
const friendIds = friendNames.map((_, index) => hexId("650000000000", index + 1));
const dmOnly = [
  { _id: hexId("650000000000", 20), fullName: "Samira Khan", profilePic: "" },
  { _id: hexId("650000000000", 21), fullName: "Jon Bell", profilePic: "" },
];

const now = Date.now();
const isoMinutesAgo = (minutes) => new Date(now - minutes * 60000).toISOString();

const conversationMessages = Array.from({ length: 16 }, (_, index) => {
  const own = index % 3 !== 0;
  const senderId = own ? me : friendIds[0];
  const receiverId = own ? friendIds[0] : me;
  const minute = 180 - index * 9;
  return {
    _id: hexId("690000000000", index + 1),
    senderId,
    receiverId,
    text:
      index === 15
        ? "The motion pass is looking much calmer. Let me know when you want to test the composer."
        : index === 14
        ? "Absolutely. The new message entrance feels light instead of bouncy."
        : `Conversation message ${index + 1} for checking scroll position and message rhythm.`,
    createdAt: isoMinutesAgo(minute),
    deliveredAt: isoMinutesAgo(minute - 1),
    seenAt: index < 6 ? isoMinutesAgo(minute - 2) : null,
    receiptsTracked: index < 6,
  };
});

const users = [
  ...friendNames.map((fullName, index) => ({
    _id: friendIds[index],
    fullName,
    profilePic: "",
    lastMessage: {
      _id: hexId("691000000000", index + 1),
      senderId: friendIds[index],
      receiverId: me,
      text: index === 0 ? "The motion pass is looking much calmer." : `Latest note from ${fullName}`,
      createdAt: isoMinutesAgo(index === 0 ? 12 : 35 + index * 25),
      type: "text",
    },
  })),
  ...dmOnly.map((user, index) => ({
    ...user,
    lastMessage: {
      _id: hexId("692000000000", index + 1),
      senderId: user._id,
      receiverId: me,
      text: "Earlier conversation",
      createdAt: isoMinutesAgo(48 + index * 14),
      type: "text",
    },
  })),
];

const friends = friendNames.map((fullName, index) => ({
  _id: friendIds[index],
  fullName,
  profilePic: "",
  createdAt: new Date(now - 86400000 * 12).toISOString(),
}));

const incomingRequests = [
  {
    requestId: hexId("693000000000", 1),
    createdAt: isoMinutesAgo(20),
    user: { _id: hexId("650000000000", 30), fullName: "Riley Fox", profilePic: "" },
  },
];
const outgoingRequests = [
  {
    requestId: hexId("693000000000", 2),
    createdAt: isoMinutesAgo(40),
    user: { _id: hexId("650000000000", 31), fullName: "Jamie Vale", profilePic: "" },
  },
];

const aiMessages = [
  {
    _id: "ai-seed-1",
    role: "assistant",
    content: "I am Tuesday. This preview lets us inspect the chat motion without real accounts.",
    createdAt: isoMinutesAgo(30),
  },
];

const discoverResults = [
  {
    _id: hexId("650000000000", 30),
    fullName: "Riley Fox",
    profilePic: "",
    relationshipState: "pending_received",
    requestId: incomingRequests[0].requestId,
  },
  {
    _id: hexId("650000000000", 32),
    fullName: "Casey Quinn",
    profilePic: "",
    relationshipState: "none",
  },
];

axiosInstance.get = async (url) => {
  if (url === "/messages/users") return { data: users };
  if (url === "/ai/history") return { data: aiMessages };
  if (url === "/friends/discover") return { data: discoverResults };
  if (url.startsWith("/messages/")) {
    return {
      data: { messages: conversationMessages, hasMore: true, nextCursor: "cursor-1" },
    };
  }
  return { data: [] };
};
axiosInstance.post = async () => ({ data: {} });
axiosInstance.put = async () => ({ data: {} });
axiosInstance.delete = async () => ({ data: {} });

useAuthStore.setState({
  authUser: { _id: me, fullName: "Alex Rivers", profilePic: "" },
  isOnline: true,
  connectionStatus: "connected",
  onlineUsers: [friendIds[0], friendIds[2], friendIds[4]],
  isCheckingAuth: false,
});
useFriendStore.setState({
  friends,
  incomingRequests,
  outgoingRequests,
  isLoading: false,
  isFriendsLoading: false,
  isRequestsLoading: false,
  discoverResults,
  actionLoading: {},
});
useChatStore.setState({
  users,
  selectedUser: friends[0],
  messages: conversationMessages,
  hasMoreMessages: true,
  nextMessageCursor: "cursor-1",
  isUsersLoading: false,
  isMessagesLoading: false,
  isLoadingOlderMessages: false,
  unreadCounts: { [friendIds[1]]: 3, [friendIds[3]]: 12 },
  processedMessageIds: new Set(conversationMessages.map((message) => message._id)),
  typingUsers: {},
});
useAiStore.setState({ aiMessages, isAiLoading: false, isAiHistoryLoading: false });

const TUESDAY = {
  _id: "tuesday-ai-companion",
  fullName: "Tuesday",
  isAi: true,
};

const appendMessage = ({ own = false, text = "A new live message just arrived." } = {}) => {
  const state = useChatStore.getState();
  const selectedId = state.selectedUser?._id || friendIds[0];
  const message = {
    _id: hexId("699000000000", state.messages.length + 1),
    senderId: own ? me : selectedId,
    receiverId: own ? selectedId : me,
    text,
    createdAt: new Date().toISOString(),
    deliveredAt: new Date().toISOString(),
    seenAt: null,
    receiptsTracked: true,
  };
  useChatStore.setState({
    messages: [...state.messages, message],
    users: state.users.map((user) =>
      user._id === selectedId ? { ...user, lastMessage: message } : user
    ),
  });
};

const bumpConversation = (userId) => {
  const state = useChatStore.getState();
  const message = {
    _id: hexId("698000000000", Date.now() % 0xffff),
    senderId: userId,
    receiverId: me,
    text: "A fresh reply moves this conversation to the top.",
    createdAt: new Date().toISOString(),
    type: "text",
  };
  useChatStore.setState({
    users: state.users.map((user) =>
      user._id === userId ? { ...user, lastMessage: message } : user
    ),
  });
};

window.__preview = {
  ids: { me, friendIds, dmOnlyIds: dmOnly.map((user) => user._id) },
  selectFriend(index = 0) {
    useChatStore.getState().setSelectedUser(friends[index]);
  },
  selectDmOnly(index = 0) {
    useChatStore.getState().setSelectedUser(dmOnly[index]);
  },
  selectTuesday() {
    useChatStore.getState().setSelectedUser(TUESDAY);
  },
  clearSelection() {
    useChatStore.getState().setSelectedUser(null);
  },
  appendMessage,
  bumpConversation,
  setTyping(show) {
    useChatStore.setState({ typingUsers: { [friendIds[0]]: Boolean(show) } });
  },
  setAiLoading(show) {
    useAiStore.setState({ isAiLoading: Boolean(show) });
  },
  setReducedMotion(reduced) {
    document.documentElement.dataset.reducedMotionTest = reduced ? "true" : "false";
  },
};

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <>
      <HomePage />
      <Toaster position="top-center" />
    </>
  </StrictMode>
);
