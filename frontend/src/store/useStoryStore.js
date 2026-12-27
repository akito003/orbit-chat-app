import { create } from "zustand";
import toast from "react-hot-toast";
import { axiosInstance } from "../lib/axios.js";
import { uploadStoryMedia } from "../lib/cloudinaryUpload.js";
import { useAuthStore } from "./useAuthStore.js";
import {
  getFirstUnseenIndex,
  getNextStoryPosition,
  getPrevStoryPosition,
  markStoryAsViewedInGroups,
  removeStoryFromGroups,
  removeUserFromGroups,
  sortStoryGroups,
  upsertStoryInGroups,
} from "../lib/stories.js";

const viewedStoryIds = new Set();
const seenOwnerViewKeys = new Set();

function adjustViewerAfterRemove(state, nextGroups) {
  if (!state.viewerOpen) {
    return {
      viewerOpen: false,
      viewerGroupIndex: 0,
      viewerStoryIndex: 0,
    };
  }
  if (nextGroups.length === 0) {
    return {
      viewerOpen: false,
      viewerGroupIndex: 0,
      viewerStoryIndex: 0,
    };
  }
  const prevGroup = state.feedGroups[state.viewerGroupIndex];
  const prevStory = prevGroup?.stories?.[state.viewerStoryIndex];
  const prevUserId = prevGroup?.user?._id;

  if (prevUserId) {
    const newGroupIdx = nextGroups.findIndex((g) => g.user?._id === prevUserId);
    if (newGroupIdx >= 0) {
      const stories = nextGroups[newGroupIdx].stories || [];
      const sameStoryIdx = prevStory?._id
        ? stories.findIndex((s) => s._id === prevStory._id)
        : -1;
      const clampedStoryIdx =
        sameStoryIdx >= 0
          ? sameStoryIdx
          : Math.min(state.viewerStoryIndex, Math.max(0, stories.length - 1));
      return {
        viewerOpen: true,
        viewerGroupIndex: newGroupIdx,
        viewerStoryIndex: clampedStoryIdx,
      };
    }
  }

  const nextGroupIdx = Math.min(state.viewerGroupIndex, nextGroups.length - 1);
  return {
    viewerOpen: true,
    viewerGroupIndex: nextGroupIdx,
    viewerStoryIndex: 0,
  };
}

let storyNewHandler = null;
let storyViewHandler = null;
let storyRemovedHandler = null;
let boundStorySocket = null;

export const useStoryStore = create((set, get) => ({
  feedGroups: [],
  hasLoadedFeed: false,
  isLoading: false,
  isCreating: false,
  uploadProgress: 0,
  error: null,
  viewerOpen: false,
  viewerGroupIndex: 0,
  viewerStoryIndex: 0,
  viewerCountsByStory: {},
  viewersByStory: {},

  loadFeed: async ({ silent = false, apiClient = axiosInstance } = {}) => {
    const requestAuthUserId = useAuthStore.getState().authUser?._id || null;
    if (!silent) {
      set({ isLoading: true, error: null });
    }
    try {
      const res = await apiClient.get("/stories/feed");
      const currentAuthUserId = useAuthStore.getState().authUser?._id || null;
      if (requestAuthUserId && currentAuthUserId !== requestAuthUserId) {
        return null;
      }
      const groups = sortStoryGroups(Array.isArray(res.data) ? res.data : []);
      set({
        feedGroups: groups,
        hasLoadedFeed: true,
        error: null,
      });
      return groups;
    } catch (err) {
      const message = err?.response?.data?.message || "Failed to load stories";
      if (!silent) {
        set({ error: message });
      }
      return null;
    } finally {
      if (!silent) {
        set({ isLoading: false });
      }
    }
  },

  createStory: async (
    { type, file, text, background, caption, onProgress },
    { apiClient = axiosInstance, uploadFn = uploadStoryMedia } = {}
  ) => {
    set({ isCreating: true, uploadProgress: 0, error: null });
    try {
      let payload;
      if (type === "text") {
        payload = {
          type: "text",
          text,
          background,
          ...(caption ? { caption } : {}),
        };
      } else {
        const handleProgress = (pct) => {
          set({ uploadProgress: pct });
          onProgress?.(pct);
        };
        const uploaded = await uploadFn(file, {
          resourceType: type,
          onProgress: handleProgress,
          apiClient,
        });
        payload = {
          type,
          uploadId: uploaded.uploadId,
          publicId: uploaded.publicId,
          version: uploaded.version,
          signature: uploaded.signature,
          ...(caption ? { caption } : {}),
        };
      }

      const res = await apiClient.post("/stories", payload);
      const created = res.data;
      const authUser = useAuthStore.getState().authUser;
      const myId = authUser?._id || created?.userId;

      if (created?._id && myId) {
        const ownerUser = {
          _id: myId,
          fullName: authUser?.fullName || "You",
          profilePic: authUser?.profilePic || "",
        };
        set((state) => ({
          feedGroups: upsertStoryInGroups(
            state.feedGroups,
            { ...created, viewedByMe: true },
            ownerUser,
            myId
          ),
          hasLoadedFeed: true,
          uploadProgress: 100,
        }));
      }

      toast.success("Story shared with your friends");
      return created;
    } catch (err) {
      const message =
        err?.response?.data?.message ||
        err?.message ||
        "Failed to share story";
      set({ error: message });
      return null;
    } finally {
      set({ isCreating: false });
    }
  },

  markStoryViewed: async (
    storyId,
    ownerId,
    { apiClient = axiosInstance } = {}
  ) => {
    if (!storyId) return false;
    const myId = useAuthStore.getState().authUser?._id || null;
    if (myId && ownerId && ownerId === myId) {
      return false;
    }
    if (viewedStoryIds.has(storyId)) {
      return false;
    }

    const currentGroup = get().feedGroups.find((g) =>
      (g.stories || []).some((s) => s._id === storyId)
    );
    const currentStory = currentGroup?.stories?.find((s) => s._id === storyId);
    if (currentStory?.viewedByMe) {
      viewedStoryIds.add(storyId);
      return false;
    }

    viewedStoryIds.add(storyId);
    set((state) => ({
      feedGroups: markStoryAsViewedInGroups(state.feedGroups, storyId, myId),
    }));

    try {
      await apiClient.post(`/stories/${storyId}/view`);
      return true;
    } catch (err) {
      // Allow retry if the request failed for a transient reason (not 404/403)
      const status = err?.response?.status;
      if (status !== 404 && status !== 403) {
        viewedStoryIds.delete(storyId);
      }
      return false;
    }
  },

  loadViewers: async (storyId, { apiClient = axiosInstance } = {}) => {
    if (!storyId) return null;
    set((state) => ({
      viewersByStory: {
        ...state.viewersByStory,
        [storyId]: {
          viewers: state.viewersByStory[storyId]?.viewers || [],
          totalCount:
            state.viewersByStory[storyId]?.totalCount ??
            state.viewerCountsByStory[storyId] ??
            0,
          isLoading: true,
          error: null,
        },
      },
    }));

    try {
      const res = await apiClient.get(`/stories/${storyId}/viewers`);
      const viewers = Array.isArray(res.data?.viewers) ? res.data.viewers : [];
      const totalCount =
        typeof res.data?.totalCount === "number"
          ? res.data.totalCount
          : viewers.length;

      set((state) => ({
        viewersByStory: {
          ...state.viewersByStory,
          [storyId]: {
            viewers,
            totalCount,
            isLoading: false,
            error: null,
          },
        },
        viewerCountsByStory: {
          ...state.viewerCountsByStory,
          [storyId]: totalCount,
        },
      }));
      return { viewers, totalCount };
    } catch (err) {
      const message = err?.response?.data?.message || "Failed to load viewers";
      set((state) => ({
        viewersByStory: {
          ...state.viewersByStory,
          [storyId]: {
            viewers: state.viewersByStory[storyId]?.viewers || [],
            totalCount: state.viewersByStory[storyId]?.totalCount ?? 0,
            isLoading: false,
            error: message,
          },
        },
      }));
      return null;
    }
  },

  deleteStory: async (storyId, { apiClient = axiosInstance } = {}) => {
    if (!storyId) return false;
    const myId = useAuthStore.getState().authUser?._id || null;
    try {
      await apiClient.delete(`/stories/${storyId}`);
      set((state) => {
        const nextGroups = removeStoryFromGroups(
          state.feedGroups,
          myId,
          storyId,
          myId
        );
        const nextViewers = { ...state.viewersByStory };
        delete nextViewers[storyId];
        const nextCounts = { ...state.viewerCountsByStory };
        delete nextCounts[storyId];
        return {
          feedGroups: nextGroups,
          viewersByStory: nextViewers,
          viewerCountsByStory: nextCounts,
          ...adjustViewerAfterRemove(state, nextGroups),
        };
      });
      toast.success("Story deleted");
      return true;
    } catch (err) {
      const message = err?.response?.data?.message || "Failed to delete story";
      toast.error(message);
      return false;
    }
  },

  openViewer: (userId) => {
    const { feedGroups } = get();
    const groupIndex = feedGroups.findIndex((g) => g.user?._id === userId);
    if (groupIndex < 0) return false;
    const storyIndex = getFirstUnseenIndex(feedGroups[groupIndex]);
    set({
      viewerOpen: true,
      viewerGroupIndex: groupIndex,
      viewerStoryIndex: storyIndex,
    });
    return true;
  },

  closeViewer: () => {
    set({ viewerOpen: false });
  },

  setViewerPosition: (groupIndex, storyIndex) => {
    set({ viewerGroupIndex: groupIndex, viewerStoryIndex: storyIndex });
  },

  nextStory: () => {
    const { feedGroups, viewerGroupIndex, viewerStoryIndex } = get();
    const nextPos = getNextStoryPosition(
      feedGroups,
      viewerGroupIndex,
      viewerStoryIndex
    );
    if (!nextPos) {
      set({ viewerOpen: false });
      return false;
    }
    set({
      viewerGroupIndex: nextPos.groupIndex,
      viewerStoryIndex: nextPos.storyIndex,
    });
    return true;
  },

  prevStory: () => {
    const { feedGroups, viewerGroupIndex, viewerStoryIndex } = get();
    const prevPos = getPrevStoryPosition(
      feedGroups,
      viewerGroupIndex,
      viewerStoryIndex
    );
    if (!prevPos) {
      return false;
    }
    set({
      viewerGroupIndex: prevPos.groupIndex,
      viewerStoryIndex: prevPos.storyIndex,
    });
    return true;
  },

  removeUserStories: (userId) => {
    if (!userId) return;
    set((state) => {
      const nextGroups = removeUserFromGroups(state.feedGroups, userId);
      if (nextGroups.length === state.feedGroups.length) return state;
      return {
        feedGroups: nextGroups,
        ...adjustViewerAfterRemove(state, nextGroups),
      };
    });
  },

  handleStoryNew: (payload, sourceSocket = null) => {
    if (!payload?.storyId) return;
    if (sourceSocket && useAuthStore.getState().socket !== sourceSocket) return;
    const { feedGroups, hasLoadedFeed } = get();
    const alreadyPresent = feedGroups.some((g) =>
      (g.stories || []).some((s) => s._id === payload.storyId)
    );
    if (alreadyPresent || !hasLoadedFeed) return;
    get().loadFeed({ silent: true });
  },

  handleStoryRemoved: (payload, sourceSocket = null) => {
    if (!payload?.storyId) return;
    if (sourceSocket && useAuthStore.getState().socket !== sourceSocket) return;
    const myId = useAuthStore.getState().authUser?._id || null;
    set((state) => {
      const nextGroups = removeStoryFromGroups(
        state.feedGroups,
        payload.userId || null,
        payload.storyId,
        myId
      );
      return {
        feedGroups: nextGroups,
        ...adjustViewerAfterRemove(state, nextGroups),
      };
    });
  },

  handleStoryView: (payload, sourceSocket = null) => {
    if (!payload?.storyId || !payload?.viewerId) return;
    if (sourceSocket && useAuthStore.getState().socket !== sourceSocket) return;
    const key = `${payload.storyId}:${payload.viewerId}`;
    if (seenOwnerViewKeys.has(key)) return;
    seenOwnerViewKeys.add(key);

    set((state) => {
      const current =
        state.viewerCountsByStory[payload.storyId] ??
        state.viewersByStory[payload.storyId]?.totalCount ??
        0;
      const nextCount = current + 1;
      const existingEntry = state.viewersByStory[payload.storyId];
      return {
        viewerCountsByStory: {
          ...state.viewerCountsByStory,
          [payload.storyId]: nextCount,
        },
        ...(existingEntry
          ? {
              viewersByStory: {
                ...state.viewersByStory,
                [payload.storyId]: {
                  ...existingEntry,
                  totalCount: nextCount,
                },
              },
            }
          : {}),
      };
    });
  },

  subscribeToStoryEvents: () => {
    const socket = useAuthStore.getState().socket;
    if (!socket) return;

    get().unsubscribeFromStoryEvents();

    boundStorySocket = socket;
    storyNewHandler = (payload) => get().handleStoryNew(payload, socket);
    storyViewHandler = (payload) => get().handleStoryView(payload, socket);
    storyRemovedHandler = (payload) => get().handleStoryRemoved(payload, socket);

    socket.on("story:new", storyNewHandler);
    socket.on("story:view", storyViewHandler);
    socket.on("story:removed", storyRemovedHandler);
  },

  unsubscribeFromStoryEvents: () => {
    if (boundStorySocket) {
      if (storyNewHandler) boundStorySocket.off("story:new", storyNewHandler);
      if (storyViewHandler) boundStorySocket.off("story:view", storyViewHandler);
      if (storyRemovedHandler)
        boundStorySocket.off("story:removed", storyRemovedHandler);
    }
    boundStorySocket = null;
    storyNewHandler = null;
    storyViewHandler = null;
    storyRemovedHandler = null;
  },

  resetStoryState: () => {
    get().unsubscribeFromStoryEvents();
    viewedStoryIds.clear();
    seenOwnerViewKeys.clear();
    set({
      feedGroups: [],
      hasLoadedFeed: false,
      isLoading: false,
      isCreating: false,
      uploadProgress: 0,
      error: null,
      viewerOpen: false,
      viewerGroupIndex: 0,
      viewerStoryIndex: 0,
      viewerCountsByStory: {},
      viewersByStory: {},
    });
  },
}));
