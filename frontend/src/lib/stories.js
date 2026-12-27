export const STORY_IMAGE_DURATION_MS = 5000;
export const STORY_TEXT_DURATION_MS = 5000;

/**
 * Returns the index of the first unseen story in a group, or 0 if all are seen.
 */
export function getFirstUnseenIndex(group) {
  const stories = group?.stories;
  if (!Array.isArray(stories) || stories.length === 0) return 0;
  const idx = stories.findIndex((s) => !s.viewedByMe);
  return idx >= 0 ? idx : 0;
}

/**
 * Advances to the next story within the current person's group, or the first
 * story of the next person's group. Returns null at the end of all stories.
 */
export function getNextStoryPosition(feedGroups, groupIndex, storyIndex) {
  if (!Array.isArray(feedGroups) || feedGroups.length === 0) return null;
  if (groupIndex < 0 || groupIndex >= feedGroups.length) return null;

  const group = feedGroups[groupIndex];
  const stories = group?.stories || [];

  if (storyIndex + 1 < stories.length) {
    return { groupIndex, storyIndex: storyIndex + 1 };
  }

  for (let nextG = groupIndex + 1; nextG < feedGroups.length; nextG++) {
    if ((feedGroups[nextG]?.stories?.length || 0) > 0) {
      return { groupIndex: nextG, storyIndex: 0 };
    }
  }

  return null;
}

/**
 * Moves to the previous story within the current person's group, or the last
 * story of the previous person's group. Returns null at the very beginning.
 */
export function getPrevStoryPosition(feedGroups, groupIndex, storyIndex) {
  if (!Array.isArray(feedGroups) || feedGroups.length === 0) return null;
  if (groupIndex < 0 || groupIndex >= feedGroups.length) return null;

  if (storyIndex > 0) {
    return { groupIndex, storyIndex: storyIndex - 1 };
  }

  for (let prevG = groupIndex - 1; prevG >= 0; prevG--) {
    const prevLen = feedGroups[prevG]?.stories?.length || 0;
    if (prevLen > 0) {
      return { groupIndex: prevG, storyIndex: prevLen - 1 };
    }
  }

  return null;
}

/**
 * Returns the next story's media descriptor for preloading, or null.
 */
export function getNextPreloadMedia(feedGroups, groupIndex, storyIndex) {
  const nextPos = getNextStoryPosition(feedGroups, groupIndex, storyIndex);
  if (!nextPos) return null;
  const nextStory = feedGroups[nextPos.groupIndex]?.stories?.[nextPos.storyIndex];
  if (!nextStory?.media?.url) return null;
  return {
    url: nextStory.media.url,
    resourceType: nextStory.media.resourceType || nextStory.type,
  };
}

/**
 * Sorts story groups with unseen groups first, then latestAt descending.
 */
export function sortStoryGroups(groups = []) {
  return [...groups].sort((a, b) => {
    if (Boolean(a.hasUnseen) !== Boolean(b.hasUnseen)) {
      return a.hasUnseen ? -1 : 1;
    }
    const tA = a.latestAt ? new Date(a.latestAt).getTime() : 0;
    const tB = b.latestAt ? new Date(b.latestAt).getTime() : 0;
    return tB - tA;
  });
}

function recomputeGroupMeta(group, myId) {
  const stories = group.stories || [];
  const isOwn = myId && group.user?._id === myId;
  const hasUnseen = isOwn ? false : stories.some((s) => !s.viewedByMe);
  let latestMs = 0;
  for (const s of stories) {
    const ms = s?.createdAt ? new Date(s.createdAt).getTime() : 0;
    if (ms > latestMs) latestMs = ms;
  }
  return {
    ...group,
    stories,
    hasUnseen,
    latestAt: latestMs > 0 ? new Date(latestMs).toISOString() : null,
  };
}

export function markStoryAsViewedInGroups(groups = [], storyId, myId = null) {
  if (!storyId || !Array.isArray(groups)) return groups;
  let changed = false;
  const updated = groups.map((group) => {
    let groupChanged = false;
    const nextStories = (group.stories || []).map((story) => {
      if (story._id === storyId && !story.viewedByMe) {
        groupChanged = true;
        return { ...story, viewedByMe: true };
      }
      return story;
    });
    if (!groupChanged) return group;
    changed = true;
    return recomputeGroupMeta({ ...group, stories: nextStories }, myId);
  });
  return changed ? sortStoryGroups(updated) : groups;
}

export function removeStoryFromGroups(groups = [], userId, storyId, myId = null) {
  if (!storyId || !Array.isArray(groups)) return groups;
  const next = [];
  for (const group of groups) {
    if (userId && group.user?._id !== userId) {
      next.push(group);
      continue;
    }
    const filtered = (group.stories || []).filter((s) => s._id !== storyId);
    if (filtered.length > 0) {
      next.push(
        filtered.length === (group.stories || []).length
          ? group
          : recomputeGroupMeta({ ...group, stories: filtered }, myId)
      );
    }
  }
  return sortStoryGroups(next);
}

export function removeUserFromGroups(groups = [], userId) {
  if (!userId || !Array.isArray(groups)) return groups;
  return groups.filter((g) => g.user?._id !== userId);
}

/**
 * Merges a newly created story into the feed groups without refetching everything.
 */
export function upsertStoryInGroups(groups = [], story, ownerUser, myId = null) {
  if (!story?._id || !ownerUser?._id) return groups;
  const existingIdx = groups.findIndex((g) => g.user?._id === ownerUser._id);

  if (existingIdx === -1) {
    const newGroup = recomputeGroupMeta(
      { user: ownerUser, stories: [story], hasUnseen: false, latestAt: null },
      myId
    );
    return sortStoryGroups([...groups, newGroup]);
  }

  const next = groups.map((group, idx) => {
    if (idx !== existingIdx) return group;
    const exists = (group.stories || []).some((s) => s._id === story._id);
    const nextStories = exists
      ? group.stories.map((s) => (s._id === story._id ? { ...s, ...story } : s))
      : [...(group.stories || []), story].sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
    return recomputeGroupMeta({ ...group, stories: nextStories }, myId);
  });

  return sortStoryGroups(next);
}

export function formatStoryTimeAgo(isoString, nowMs = Date.now()) {
  if (!isoString) return "";
  const ts = new Date(isoString).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return "now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d`;
}

export function formatStoryAriaPosition(name, storyIndex, total) {
  const safeName = name || "Friend";
  const safeTotal = Math.max(1, Number(total) || 1);
  const safePos = Math.min(safeTotal, Math.max(1, (Number(storyIndex) || 0) + 1));
  return `${safeName}, story ${safePos} of ${safeTotal}`;
}
