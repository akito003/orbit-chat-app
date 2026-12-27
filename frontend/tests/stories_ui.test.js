/**
 * Automated Frontend Verification Suite for Friends-Only Stories:
 * - Pure viewer progression helpers (first unseen, next/prev across stories & people, preload, aria label)
 * - Composer validation helpers (video MIME/size/duration, text/background/caption limits)
 * - Story image compression helper (max 1080px, WebP 0.85, JPEG fallback, non-image rejection)
 * - uploadStoryMedia sends purpose='story' with no receiverId
 * - useStoryStore (feed merging, view dedupe, own-story skip, socket events, friend removal, delete, logout reset)
 * - DiscoverPage / StoriesStrip empty & filled states (positioned above Friends' status)
 * - Static accessibility & Eclipse token checks on StoryViewerModal & StoryComposerModal
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import {
  formatStoryAriaPosition,
  formatStoryTimeAgo,
  getFirstUnseenIndex,
  getNextPreloadMedia,
  getNextStoryPosition,
  getPrevStoryPosition,
} from "../src/lib/stories.js";
import {
  STORY_IMAGE_MAX_SIDE_PX,
  STORY_TEXT_MAX_LENGTH,
  STORY_VIDEO_MAX_BYTES,
  compressStoryImage,
  validateStoryCaption,
  validateStoryTextDraft,
  validateStoryVideoFile,
} from "../src/lib/storyMedia.js";
import { uploadStoryMedia } from "../src/lib/cloudinaryUpload.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendRoot = path.resolve(__dirname, "..");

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

function makeFakeCanvas({ supportsWebp = true } = {}) {
  const calls = [];
  return {
    calls,
    create: (width, height) => ({
      width,
      height,
      getContext: () => ({
        drawImage: (_el, _x, _y, w, h) => calls.push({ width: w, height: h }),
      }),
      toDataURL: (mime, quality) => {
        calls.push({ mime, quality });
        if (mime === "image/webp" && !supportsWebp) {
          return "data:image/png;base64,iVBORw0KGgo=";
        }
        return `data:${mime};base64,AAAA`;
      },
    }),
  };
}

async function runTests() {
  console.log("=================================================");
  console.log("   ORBIT: STORIES FRONTEND TEST SUITE");
  console.log("=================================================\n");

  const fixedNow = Date.parse("2026-12-26T12:00:00.000Z");

  // 1. Viewer progression helpers
  console.log("TEST 1: Viewer progression & formatting helpers");
  {
    const groups = [
      {
        user: { _id: "u1", fullName: "Riya" },
        hasUnseen: true,
        stories: [
          { _id: "s1", type: "image", media: { url: "https://ex/1.jpg", resourceType: "image" }, viewedByMe: true },
          { _id: "s2", type: "image", media: { url: "https://ex/2.jpg", resourceType: "image" }, viewedByMe: false },
          { _id: "s3", type: "text", text: "hi", viewedByMe: false },
        ],
      },
      {
        user: { _id: "u2", fullName: "Dev" },
        hasUnseen: false,
        stories: [
          { _id: "s4", type: "video", media: { url: "https://ex/4.mp4", resourceType: "video" }, viewedByMe: true },
        ],
      },
    ];

    assert(getFirstUnseenIndex(groups[0]) === 1, "getFirstUnseenIndex jumps to first unseen story");
    assert(getFirstUnseenIndex(groups[1]) === 0, "getFirstUnseenIndex falls back to 0 when all seen");

    const n1 = getNextStoryPosition(groups, 0, 1);
    const n2 = getNextStoryPosition(groups, 0, 2);
    const n3 = getNextStoryPosition(groups, 1, 0);
    assert(
      n1?.groupIndex === 0 && n1?.storyIndex === 2 &&
        n2?.groupIndex === 1 && n2?.storyIndex === 0 &&
        n3 === null,
      "getNextStoryPosition advances within group, across people, and returns null at the end"
    );

    const p1 = getPrevStoryPosition(groups, 1, 0);
    const p2 = getPrevStoryPosition(groups, 0, 2);
    const p3 = getPrevStoryPosition(groups, 0, 0);
    assert(
      p1?.groupIndex === 0 && p1?.storyIndex === 2 &&
        p2?.groupIndex === 0 && p2?.storyIndex === 1 &&
        p3 === null,
      "getPrevStoryPosition steps back within group, to previous person's last story, and null at start"
    );

    const preload = getNextPreloadMedia(groups, 0, 2);
    assert(
      preload?.url === "https://ex/4.mp4" && preload?.resourceType === "video",
      "getNextPreloadMedia resolves next story asset across people"
    );

    assert(
      formatStoryAriaPosition("Riya", 1, 4) === "Riya, story 2 of 4" &&
        formatStoryTimeAgo(new Date(fixedNow - 20_000).toISOString(), fixedNow) === "now" &&
        formatStoryTimeAgo(new Date(fixedNow - 10 * 60_000).toISOString(), fixedNow) === "10m" &&
        formatStoryTimeAgo(new Date(fixedNow - 3 * 3600_000).toISOString(), fixedNow) === "3h",
      "formatStoryAriaPosition and formatStoryTimeAgo format cleanly"
    );
  }

  // 2. Composer validation helpers
  console.log("\nTEST 2: Story composer validation helpers");
  {
    const badMime = validateStoryVideoFile({ type: "video/quicktime", size: 1024 });
    const tooBig = validateStoryVideoFile({ type: "video/mp4", size: STORY_VIDEO_MAX_BYTES + 1 });
    const tooLong = validateStoryVideoFile({ type: "video/mp4", size: 1024 }, { durationSeconds: 15.5 });
    const okVid = validateStoryVideoFile({ type: "video/webm", size: 1024 * 1024 }, { durationSeconds: 14.9 });
    assert(
      !badMime.valid && !tooBig.valid && !tooLong.valid && okVid.valid,
      "validateStoryVideoFile enforces mp4/webm, <=20MB, and <=15s"
    );

    const emptyText = validateStoryTextDraft({ text: "   ", background: "eclipse" });
    const longText = validateStoryTextDraft({ text: "a".repeat(STORY_TEXT_MAX_LENGTH + 1), background: "eclipse" });
    const badBg = validateStoryTextDraft({ text: "hi", background: "rainbow" });
    const longCaption = validateStoryCaption("c".repeat(101));
    const okText = validateStoryTextDraft({ text: "  Orbit mood ", background: "violet", caption: "  late night " });
    assert(
      !emptyText.valid &&
        !longText.valid &&
        !badBg.valid &&
        !longCaption.valid &&
        okText.valid &&
        okText.payload.text === "Orbit mood" &&
        okText.payload.caption === "late night",
      "validateStoryTextDraft enforces text length, preset background, and caption limits"
    );
  }

  // 3. Story image compression helper
  console.log("\nTEST 3: compressStoryImage helper");
  {
    let rejectedNonImg = false;
    try {
      await compressStoryImage({ type: "application/pdf", size: 100 });
    } catch {
      rejectedNonImg = true;
    }
    assert(rejectedNonImg, "compressStoryImage rejects non-image files");

    const webpCanvas = makeFakeCanvas({ supportsWebp: true });
    const resWebp = await compressStoryImage(
      { type: "image/jpeg", size: 500_000 },
      {
        _loadImage: async () => ({ element: {}, width: 2160, height: 1080 }),
        _createCanvas: webpCanvas.create,
      }
    );
    assert(
      resWebp.width === STORY_IMAGE_MAX_SIDE_PX &&
        resWebp.height === 540 &&
        resWebp.mimeType === "image/webp" &&
        resWebp.dataUrl.startsWith("data:image/webp"),
      "compressStoryImage scales longest side to 1080px and exports WebP at quality 0.85"
    );

    const jpegCanvas = makeFakeCanvas({ supportsWebp: false });
    const resJpeg = await compressStoryImage(
      { type: "image/png", size: 500_000 },
      {
        _loadImage: async () => ({ element: {}, width: 800, height: 1600 }),
        _createCanvas: jpegCanvas.create,
      }
    );
    assert(
      resJpeg.width === 540 &&
        resJpeg.height === STORY_IMAGE_MAX_SIDE_PX &&
        resJpeg.mimeType === "image/jpeg",
      "compressStoryImage falls back to JPEG when WebP encoding is unavailable"
    );
  }

  // 4. uploadStoryMedia uses purpose='story' with no receiverId
  console.log("\nTEST 4: uploadStoryMedia uses purpose='story'");
  {
    let capturedSigBody = null;
    let capturedFolder = null;
    const res = await uploadStoryMedia(new Blob(["abc"], { type: "image/webp" }), {
      resourceType: "image",
      apiClient: {
        post: async (url, body) => {
          if (url === "/media/signature") capturedSigBody = body;
          return {
            data: {
              uploadId: "up1",
              signature: "sig1",
              timestamp: 123,
              apiKey: "k",
              cloudName: "c",
              assetFolder: "pulse/stories/u1",
              publicId: "story_up1",
              allowedFormats: ["webp", "jpg"],
            },
          };
        },
      },
      uploadClient: {
        post: async (_url, formData) => {
          capturedFolder = formData.get("asset_folder");
          return {
            data: {
              public_id: "story_up1",
              version: 1,
              signature: "resp_sig",
              secure_url: "https://res.cloudinary.com/c/story_up1.webp",
            },
          };
        },
      },
    });

    assert(
      capturedSigBody?.purpose === "story" &&
        !("receiverId" in capturedSigBody) &&
        capturedFolder === "pulse/stories/u1" &&
        res.uploadId === "up1",
      "uploadStoryMedia requests purpose='story' without receiverId and uploads to signed folder"
    );
  }

  // 5. useStoryStore & DiscoverPage SSR rendering
  console.log("\nTEST 5: useStoryStore & DiscoverPage empty/filled states");
  const vite = await createViteServer({
    root: frontendRoot,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });

  const origUseSyncExternalStore = React.useSyncExternalStore;
  React.useSyncExternalStore = (subscribe, getSnapshot) =>
    origUseSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  try {
    const { useAuthStore } = await vite.ssrLoadModule("/src/store/useAuthStore.js");
    const { useFriendStore } = await vite.ssrLoadModule("/src/store/useFriendStore.js");
    const { useStoryStore } = await vite.ssrLoadModule("/src/store/useStoryStore.js");
    const { default: DiscoverPage } = await vite.ssrLoadModule("/src/pages/DiscoverPage.jsx");

    const mockSocket = { id: "s-live" };
    const staleSocket = { id: "s-stale" };
    useAuthStore.setState({
      authUser: { _id: "me", fullName: "Alok", profilePic: "" },
      socket: mockSocket,
      onlineUsers: ["f1"],
    });
    useFriendStore.setState({
      friends: [],
      incomingRequests: [],
      outgoingRequests: [],
      discoverResults: [],
      isLoading: false,
      isDiscoverLoading: false,
      error: null,
      actionLoading: {},
    });

    // Empty state on DiscoverPage
    useStoryStore.getState().resetStoryState();
    const emptyHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, { initialEntries: ["/discover"] }, React.createElement(DiscoverPage))
    );
    const storiesIdx = emptyHtml.indexOf("data-stories-section");
    const friendsStatusIdx = emptyHtml.indexOf("data-friends-status-section");
    assert(
      storiesIdx >= 0 &&
        friendsStatusIdx > storiesIdx &&
        emptyHtml.includes("data-stories-empty") &&
        emptyHtml.includes("Add story"),
      "DiscoverPage places Stories above Friends' status and renders empty state with Add story"
    );

    // Load feed & merge created story
    const feedFixture = [
      {
        user: { _id: "f1", fullName: "Riya Verma", profilePic: "" },
        hasUnseen: true,
        latestAt: new Date(fixedNow - 60_000).toISOString(),
        stories: [
          {
            _id: "sf1",
            userId: "f1",
            type: "text",
            text: "Late night coffee",
            background: "eclipse",
            caption: "",
            createdAt: new Date(fixedNow - 60_000).toISOString(),
            expiresAt: new Date(fixedNow + 3600_000).toISOString(),
            viewedByMe: false,
          },
        ],
      },
    ];
    await useStoryStore.getState().loadFeed({
      apiClient: { get: async () => ({ data: feedFixture }) },
    });

    const filledHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, { initialEntries: ["/discover"] }, React.createElement(DiscoverPage))
    );
    assert(
      filledHtml.includes("Riya Verma") &&
        filledHtml.includes("Late night coffee") &&
        filledHtml.includes("data-stories-desktop") &&
        filledHtml.includes("data-stories-mobile") &&
        !filledHtml.includes("data-stories-empty"),
      "DiscoverPage renders filled Stories strip on desktop and mobile"
    );

    // View dedupe & own-story skip
    let viewCalls = 0;
    const mockApi = {
      post: async () => {
        viewCalls++;
        return { status: 204 };
      },
      delete: async () => ({ status: 200 }),
    };
    await useStoryStore.getState().markStoryViewed("sf1", "f1", { apiClient: mockApi });
    await useStoryStore.getState().markStoryViewed("sf1", "f1", { apiClient: mockApi });
    await useStoryStore.getState().markStoryViewed("own1", "me", { apiClient: mockApi });
    assert(
      viewCalls === 1 &&
        useStoryStore.getState().feedGroups[0].hasUnseen === false &&
        useStoryStore.getState().feedGroups[0].stories[0].viewedByMe === true,
      "markStoryViewed calls POST /view once per friend story, skips own stories, and updates hasUnseen"
    );

    // createStory upserts own group without refetching
    const created = await useStoryStore.getState().createStory(
      { type: "text", text: "Hello friends", background: "violet" },
      {
        apiClient: {
          post: async () => ({
            data: {
              _id: "own1",
              userId: "me",
              type: "text",
              text: "Hello friends",
              background: "violet",
              caption: "",
              createdAt: new Date(fixedNow).toISOString(),
              expiresAt: new Date(fixedNow + 86400_000).toISOString(),
            },
          }),
        },
      }
    );
    assert(
      created?._id === "own1" && useStoryStore.getState().feedGroups.some((g) => g.user._id === "me"),
      "createStory merges own newly created story directly into feedGroups"
    );

    // story:view updates viewer count with dedupe and ignores stale sockets
    useStoryStore.getState().handleStoryView({ storyId: "own1", viewerId: "f1" }, staleSocket);
    useStoryStore.getState().handleStoryView({ storyId: "own1", viewerId: "f1" }, mockSocket);
    useStoryStore.getState().handleStoryView({ storyId: "own1", viewerId: "f1" }, mockSocket);
    useStoryStore.getState().handleStoryView({ storyId: "own1", viewerId: "f2" }, mockSocket);
    assert(
      useStoryStore.getState().viewerCountsByStory.own1 === 2,
      "story:view ignores stale sockets, dedupes duplicate viewer events, and increments owner count"
    );

    // story:removed removes friend's story immediately
    useStoryStore.getState().handleStoryRemoved({ userId: "f1", storyId: "sf1" }, mockSocket);
    assert(
      !useStoryStore.getState().feedGroups.some((g) => g.user._id === "f1"),
      "story:removed removes empty friend group immediately"
    );

    // Friend removal clears remaining stories for that peer
    useStoryStore.setState({ feedGroups: feedFixture });
    useStoryStore.getState().openViewer("f1");
    useStoryStore.getState().removeUserStories("f1");
    assert(
      !useStoryStore.getState().feedGroups.some((g) => g.user._id === "f1") &&
        useStoryStore.getState().viewerOpen === false,
      "removeUserStories drops removed friend's stories and closes viewer if open on them"
    );

    // Logout reset (clearAuth) clears story state
    useStoryStore.setState({
      feedGroups: feedFixture,
      viewerOpen: true,
      viewerCountsByStory: { own1: 3 },
      hasLoadedFeed: true,
    });
    useAuthStore.getState().clearAuth();
    assert(
      useStoryStore.getState().feedGroups.length === 0 &&
        useStoryStore.getState().viewerOpen === false &&
        Object.keys(useStoryStore.getState().viewerCountsByStory).length === 0 &&
        useStoryStore.getState().hasLoadedFeed === false,
      "clearAuth resets all story store state on logout"
    );
  } finally {
    React.useSyncExternalStore = origUseSyncExternalStore;
    await vite.close();
  }

  // 6. Static accessibility & token checks
  console.log("\nTEST 6: Accessibility & Eclipse token checks");
  {
    const viewerSrc = fs.readFileSync(
      path.join(frontendRoot, "src/components/StoryViewerModal.jsx"),
      "utf8"
    );
    const composerSrc = fs.readFileSync(
      path.join(frontendRoot, "src/components/StoryComposerModal.jsx"),
      "utf8"
    );

    assert(
      viewerSrc.includes("<ModalDialog") &&
        viewerSrc.includes("h-dvh") &&
        viewerSrc.includes('aria-live="polite"') &&
        viewerSrc.includes("playsInline") &&
        viewerSrc.includes("visibilitychange") &&
        !viewerSrc.includes("window.confirm") &&
        !/(bg|text|border)-crimson\b/.test(viewerSrc),
      "StoryViewerModal uses ModalDialog, h-dvh, polite live region, playsInline, visibility pause, inline confirm, and no crimson"
    );

    assert(
      composerSrc.includes("<ModalDialog") &&
        composerSrc.includes("Visible to your friends for 24 hours") &&
        composerSrc.includes('role="tablist"') &&
        composerSrc.includes("text-danger") &&
        !/(bg|text|border)-crimson\b/.test(composerSrc) &&
        composerSrc.includes("min-h-[44px]"),
      "StoryComposerModal reuses ModalDialog with tabs, 24h note, danger errors, 44px targets, and no crimson"
    );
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
