/**
 * Automated Verification Suite for Frontend 1:1 Video Calls:
 * - Outgoing & incoming video happy paths (including "Answer with camera off")
 * - Camera constraints (640x360, ideal 24 / max 30 fps, facingMode: "user")
 * - Camera denied/unavailable falls back to audio-only and continues with toast
 * - Mic denied ends call cleanly as in voice flow
 * - Bitrate cap (~500 kbps via RTCRtpSender.setParameters)
 * - Camera on/off toggle sends & handles media-state signal; sent again on connect
 * - Unknown signal data.kind ignored safely
 * - Flip camera visibility (enumerateDevices) & replaceTrack switching
 * - Cleanup of all audio/video tracks and all media elements on every end path
 * - CallScreen, IncomingCallModal, ChatHeader, MessageBubble & Sidebar video UI/labels
 * - Video debug stats logging (bitrate + inbound video bytes) without SDP or IPs
 */

import React from "react";
import path from "path";
import { fileURLToPath } from "url";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import { useAuthStore } from "../src/store/useAuthStore.js";
import { CALL_STATES, useCallStore } from "../src/store/useCallStore.js";
import {
  createWebRtcCallManager,
  VIDEO_MAX_BITRATE_BPS,
} from "../src/lib/callManager.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendRoot = path.resolve(__dirname, "..");

const USER_A = "65000000000000000000000a";
const USER_B = "65000000000000000000000b";
const PEER_A = { _id: USER_A, fullName: "Alice", profilePic: "" };
const PEER_B = { _id: USER_B, fullName: "Bob", profilePic: "" };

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

function createMockSocket() {
  const listeners = new Map();
  const emitted = [];
  return {
    id: `vsock_${Math.random().toString(36).slice(2, 8)}`,
    connected: true,
    listeners,
    emitted,
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    },
    off(event, fn) {
      if (!fn) {
        listeners.delete(event);
        return;
      }
      listeners.set(
        event,
        (listeners.get(event) || []).filter((cb) => cb !== fn)
      );
    },
    emit(event, payload) {
      emitted.push({ event, payload });
    },
    trigger(event, payload) {
      if (event === "disconnect") this.connected = false;
      if (event === "connect") this.connected = true;
      for (const fn of [...(listeners.get(event) || [])]) fn(payload);
    },
  };
}

function createFakeVideoEnv() {
  const allTracks = [];
  const peerConnections = [];
  const mediaRequests = [];

  class FakeTrack {
    constructor(kind, facingMode = null) {
      this.kind = kind;
      this.facingMode = facingMode;
      this.enabled = true;
      this.muted = false;
      this.readyState = "live";
      this.stopped = false;
      allTracks.push(this);
    }
    stop() {
      this.stopped = true;
      this.readyState = "ended";
    }
  }

  class FakeStream {
    constructor(tracks = []) {
      this.tracks = [...tracks];
    }
    getTracks() {
      return [...this.tracks];
    }
    getAudioTracks() {
      return this.tracks.filter((t) => t.kind === "audio");
    }
    getVideoTracks() {
      return this.tracks.filter((t) => t.kind === "video");
    }
    addTrack(track) {
      if (!this.tracks.includes(track)) this.tracks.push(track);
    }
    removeTrack(track) {
      this.tracks = this.tracks.filter((t) => t !== track);
    }
  }

  class FakeSender {
    constructor(track) {
      this.track = track;
      this.params = { encodings: [{}] };
      this.setParametersCalls = [];
      this.replacedTracks = [];
    }
    getParameters() {
      return this.params;
    }
    async setParameters(next) {
      this.params = next;
      this.setParametersCalls.push(next);
    }
    async replaceTrack(nextTrack) {
      this.replacedTracks.push(nextTrack);
      this.track = nextTrack;
    }
  }

  class FakeRTCPeerConnection {
    constructor(config) {
      this.config = config;
      this.connectionState = "new";
      this.iceConnectionState = "new";
      this.signalingState = "stable";
      this.remoteDescription = null;
      this.localDescription = null;
      this.senders = [];
      this.transceivers = [];
      this.addTransceiverCalls = [];
      this.callOrder = [];
      this.closed = false;
      this.statsReports = [];
      this.onicecandidate = null;
      this.oniceconnectionstatechange = null;
      this.onsignalingstatechange = null;
      this.ontrack = null;
      this.onconnectionstatechange = null;
      peerConnections.push(this);
    }
    addTrack(track) {
      this.callOrder.push({ action: "addTrack", kind: track.kind, enabled: track.enabled });
      const sender = new FakeSender(track);
      this.senders.push(sender);
      this.transceivers.push({
        direction: "sendrecv",
        sender,
        receiver: { track: { kind: track.kind } },
      });
    }
    addTransceiver(kind, init = {}) {
      const direction = init.direction || "sendrecv";
      this.callOrder.push({ action: "addTransceiver", kind, direction });
      this.addTransceiverCalls.push({ kind, direction });
      const sender = new FakeSender(null);
      this.senders.push(sender);
      const transceiver = {
        direction,
        sender,
        receiver: { track: { kind } },
      };
      this.transceivers.push(transceiver);
      return transceiver;
    }
    getTransceivers() {
      return this.transceivers;
    }
    getSenders() {
      return this.senders;
    }
    async createOffer() {
      this.callOrder.push({ action: "createOffer" });
      return { type: "offer", sdp: "v=0-fake-video-offer" };
    }
    async createAnswer() {
      this.callOrder.push({ action: "createAnswer" });
      return { type: "answer", sdp: "v=0-fake-video-answer" };
    }
    async setLocalDescription(desc) {
      this.localDescription = desc;
    }
    async setRemoteDescription(desc) {
      this.remoteDescription = desc;
    }
    async addIceCandidate() {}
    async getStats() {
      return new Map(this.statsReports.map((r) => [r.id, r]));
    }
    close() {
      this.closed = true;
    }
    setConnState(next) {
      this.connectionState = next;
      this.onconnectionstatechange?.();
    }
  }

  function makeMediaEl() {
    return {
      srcObject: null,
      muted: false,
      volume: 1,
      autoplay: false,
      playsInline: false,
      playCount: 0,
      play() {
        this.playCount += 1;
        return Promise.resolve();
      },
    };
  }

  return {
    allTracks,
    peerConnections,
    mediaRequests,
    FakeTrack,
    FakeStream,
    FakeRTCPeerConnection,
    makeMediaEl,
  };
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: FRONTEND 1:1 VIDEO CALLS TEST SUITE");
  console.log("=================================================\n");

  function setup({
    authUser = PEER_A,
    devices = [{ kind: "videoinput", deviceId: "cam1" }],
    getUserMediaImpl,
    debugEnabled = false,
    statsIntervalMs = 2000,
  } = {}) {
    useCallStore.getState().unsubscribeFromCallEvents();
    useCallStore.getState().resetCallState();

    const env = createFakeVideoEnv();
    const errors = [];
    const infos = [];
    const debugLogs = [];
    const audioEl = env.makeMediaEl();
    const remoteVideoEl = env.makeMediaEl();
    const localVideoEl = env.makeMediaEl();

    const defaultGetUserMedia = async (constraints) => {
      env.mediaRequests.push(constraints);
      const tracks = [];
      if (constraints.audio) tracks.push(new env.FakeTrack("audio"));
      if (constraints.video) {
        const fm =
          typeof constraints.video === "object"
            ? constraints.video.facingMode || "user"
            : "user";
        tracks.push(new env.FakeTrack("video", fm));
      }
      return new env.FakeStream(tracks);
    };

    const manager = createWebRtcCallManager({
      fetchIceServers: async () => [{ urls: "stun:stun.cloudflare.com:3478" }],
      getUserMediaFn: getUserMediaImpl
        ? (c) => {
            env.mediaRequests.push(c);
            return getUserMediaImpl(c, env);
          }
        : defaultGetUserMedia,
      enumerateDevicesFn: async () => devices,
      getPeerConnectionCtor: () => env.FakeRTCPeerConnection,
      getMediaStreamCtor: () => env.FakeStream,
      forceTurnRelay: () => false,
      debugEnabled: () => debugEnabled,
      debugLog: (label, details) => debugLogs.push({ label, details }),
      statsIntervalMs,
    });

    manager.registerAudioElement(audioEl);
    manager.registerRemoteVideoElement(remoteVideoEl);
    manager.registerLocalVideoElement(localVideoEl);

    const socket = createMockSocket();
    useAuthStore.setState({ authUser, socket, onlineUsers: [USER_A, USER_B] });
    useCallStore.getState()._configureDeps({
      manager,
      ringtone: { start() {}, stop() {}, async resume() { return true; } },
      toastError: (msg) => errors.push(msg),
      toastInfo: (msg) => infos.push(msg),
    });
    useCallStore.getState().subscribeToCallEvents();

    return { env, manager, socket, errors, infos, debugLogs, audioEl, remoteVideoEl, localVideoEl };
  }

  // 1. Outgoing video happy path, constraints, bitrate cap, dual-stream attach, media-state & cleanup
  console.log("TEST 1: Outgoing video happy path, bitrate cap, media-state & cleanup");
  {
    const ctx = setup({
      authUser: PEER_A,
      devices: [
        { kind: "videoinput", deviceId: "front" },
        { kind: "videoinput", deviceId: "back" },
      ],
    });

    const started = useCallStore.getState().startVideoCall(PEER_B);
    assert(
      started &&
        useCallStore.getState().mode === "video" &&
        useCallStore.getState().status === CALL_STATES.OUTGOING_RINGING &&
        ctx.socket.emitted.some(
          (e) => e.event === "call:invite" && e.payload.toUserId === USER_B && e.payload.mode === "video"
        ),
      "startVideoCall sets mode='video' and emits call:invite { mode: 'video' }"
    );

    ctx.socket.trigger("call:ringing", { callId: "vid_1" });
    await useCallStore.getState().handleCallAccepted({ callId: "vid_1" });

    const gumConstraints = ctx.env.mediaRequests[0];
    const pc = ctx.env.peerConnections[0];
    const videoSender = pc.getSenders().find((s) => s.track?.kind === "video");
    const addVideoIdx = pc.callOrder.findIndex((c) => c.action === "addTrack" && c.kind === "video");
    const offerIdx = pc.callOrder.findIndex((c) => c.action === "createOffer");

    assert(
      gumConstraints?.audio === true &&
        gumConstraints?.video?.width?.ideal === 640 &&
        gumConstraints?.video?.height?.ideal === 360 &&
        gumConstraints?.video?.frameRate?.ideal === 24 &&
        gumConstraints?.video?.frameRate?.max === 30 &&
        gumConstraints?.video?.facingMode === "user",
      "getUserMedia requests expected 640x360, 24/30 fps, facingMode='user' video constraints"
    );

    assert(
      addVideoIdx !== -1 &&
        offerIdx !== -1 &&
        addVideoIdx < offerIdx &&
        videoSender?.setParametersCalls?.[0]?.encodings?.[0]?.maxBitrate === VIDEO_MAX_BITRATE_BPS,
      "Video track added before offer and RTCRtpSender capped at ~500 kbps"
    );

    assert(
      useCallStore.getState().hasMultipleCameras === true &&
        ctx.localVideoEl.srcObject !== null &&
        ctx.localVideoEl.muted === true,
      "Multiple cameras detected and local preview attached muted"
    );

    // Remote tracks arrive separately without streams[0] -> merged into one remoteStream for audio + video
    const remoteAudioTrack = new ctx.env.FakeTrack("audio");
    const remoteVideoTrack = new ctx.env.FakeTrack("video");
    pc.ontrack?.({ streams: [], track: remoteAudioTrack });
    pc.ontrack?.({ streams: [], track: remoteVideoTrack });
    assert(
      ctx.audioEl.srcObject !== null &&
        ctx.remoteVideoEl.srcObject === ctx.audioEl.srcObject &&
        ctx.audioEl.muted === false &&
        ctx.remoteVideoEl.muted === true &&
        ctx.audioEl.srcObject.getTracks().length === 2,
      "Remote audio and video share combined stream; audio plays unmuted while video element stays muted"
    );

    // Connecting emits initial media-state
    pc.setConnState("connected");
    assert(
      useCallStore.getState().status === CALL_STATES.ACTIVE &&
        ctx.socket.emitted.some(
          (e) =>
            e.event === "call:signal" &&
            e.payload.data?.kind === "media-state" &&
            e.payload.data?.cameraOn === true
        ),
      "Connecting sends initial media-state { cameraOn: true }"
    );

    // Toggle camera off -> replaces sender track with null, stops old track & emits media-state { cameraOn: false }
    const localVideoTrack = ctx.env.allTracks.find((t) => t.kind === "video");
    ctx.socket.emitted.length = 0;
    await useCallStore.getState().toggleCamera();
    assert(
      useCallStore.getState().isCameraOn === false &&
        localVideoTrack.stopped === true &&
        videoSender.replacedTracks.at(-1) === null &&
        ctx.socket.emitted.some(
          (e) =>
            e.event === "call:signal" &&
            e.payload.data?.kind === "media-state" &&
            e.payload.data?.cameraOn === false
        ),
      "toggleCamera off replaces sender track with null, stops camera track, and emits media-state { cameraOn: false }"
    );

    // Toggle camera back ON -> acquires new video track, attaches via replaceTrack (NOT addTrack) & re-applies bitrate
    const addTrackCountBefore = pc.callOrder.filter((c) => c.action === "addTrack").length;
    const bitrateCountBefore = videoSender.setParametersCalls.length;
    await useCallStore.getState().toggleCamera();
    const reenabledTrack = videoSender.track;
    assert(
      useCallStore.getState().isCameraOn === true &&
        reenabledTrack?.kind === "video" &&
        reenabledTrack !== localVideoTrack &&
        pc.callOrder.filter((c) => c.action === "addTrack").length === addTrackCountBefore &&
        videoSender.setParametersCalls.length > bitrateCountBefore,
      "toggleCamera on re-acquires video track, uses replaceTrack (not addTrack), and re-applies bitrate cap"
    );

    // Receiving peer media-state toggles remoteCameraOn
    await useCallStore.getState().handleCallSignal({
      callId: "vid_1",
      data: { kind: "media-state", cameraOn: false },
    });
    assert(
      useCallStore.getState().remoteCameraOn === false,
      "Incoming media-state { cameraOn: false } sets remoteCameraOn=false"
    );
    await useCallStore.getState().handleCallSignal({
      callId: "vid_1",
      data: { kind: "media-state", cameraOn: true },
    });
    assert(
      useCallStore.getState().remoteCameraOn === true,
      "Incoming media-state { cameraOn: true } restores remoteCameraOn=true"
    );

    // Unknown signal kind ignored safely
    const unknownHandled = await ctx.manager.handleSignal("vid_1", {
      kind: "future-feature",
      payload: 123,
    });
    assert(
      unknownHandled === false && useCallStore.getState().status === CALL_STATES.ACTIVE,
      "Unknown signal data.kind is ignored safely"
    );

    // Flip camera calls replaceTrack with facingMode='environment' and stops previous local video track
    const prevFacing = useCallStore.getState().facingMode;
    await useCallStore.getState().flipCamera();
    assert(
      prevFacing === "user" &&
        useCallStore.getState().facingMode === "environment" &&
        videoSender.replacedTracks.at(-1)?.facingMode === "environment" &&
        reenabledTrack.stopped === true,
      "flipCamera replaces video track with environment camera and stops old track"
    );

    // Hang up stops ALL local tracks & clears audio + both video elements
    const activeVideoTrack = videoSender.track;
    useCallStore.getState().hangUp();
    assert(
      pc.closed &&
        ctx.audioEl.srcObject === null &&
        ctx.remoteVideoEl.srcObject === null &&
        ctx.localVideoEl.srcObject === null &&
        activeVideoTrack.stopped === true &&
        ctx.env.allTracks.find((t) => t.kind === "audio").stopped === true,
      "hangUp closes PC, stops all audio & video tracks, and clears audio/video elements"
    );
  }

  // 2. Incoming video happy path + single-camera flip hidden + "Answer with camera off"
  console.log("\nTEST 2: Incoming video, camera-off answer & single-camera flip hidden");
  {
    const ctx = setup({
      authUser: PEER_B,
      devices: [{ kind: "videoinput", deviceId: "only-one" }],
    });
    ctx.socket.trigger("call:incoming", {
      callId: "vid_in_1",
      mode: "video",
      from: PEER_A,
    });
    assert(
      useCallStore.getState().status === CALL_STATES.INCOMING_RINGING &&
        useCallStore.getState().mode === "video",
      "Incoming video invite sets mode='video' and enters incoming_ringing"
    );

    await useCallStore.getState().acceptCall({ withCamera: false });
    const calleePc = ctx.env.peerConnections[0];
    // Simulate caller offer introducing a recvonly video transceiver
    const offerVideoSender = {
      track: null,
      params: { encodings: [{}] },
      setParametersCalls: [],
      replacedTracks: [],
      getParameters() {
        return this.params;
      },
      async setParameters(next) {
        this.params = next;
        this.setParametersCalls.push(next);
      },
      async replaceTrack(t) {
        this.replacedTracks.push(t);
        this.track = t;
      },
    };
    const origSetRemote = calleePc.setRemoteDescription.bind(calleePc);
    calleePc.setRemoteDescription = async (desc) => {
      await origSetRemote(desc);
      if (desc?.type === "offer") {
        calleePc.transceivers.push({
          direction: "recvonly",
          sender: offerVideoSender,
          receiver: { track: { kind: "video" } },
        });
      }
    };
    await useCallStore.getState().handleCallSignal({
      callId: "vid_in_1",
      data: { type: "offer", sdp: "v=0-offer-with-video" },
    });
    const videoTr = calleePc.getTransceivers().find((t) => t.receiver?.track?.kind === "video");
    assert(
      ctx.env.mediaRequests.length === 1 &&
        ctx.env.mediaRequests[0].audio === true &&
        ctx.env.mediaRequests[0].video === false &&
        useCallStore.getState().isCameraOn === false &&
        useCallStore.getState().hasMultipleCameras === false &&
        videoTr?.direction === "sendrecv" &&
        calleePc.addTransceiverCalls.length === 0 &&
        ctx.socket.emitted.some((e) => e.event === "call:accept" && e.payload.callId === "vid_in_1"),
      "Answer with camera off skips camera request and negotiates existing video transceiver as sendrecv"
    );

    // Turning camera on later uses replaceTrack on that transceiver's sender (NOT addTrack) & re-applies bitrate
    const calleeAddTrackBefore = calleePc.callOrder.filter((c) => c.action === "addTrack").length;
    ctx.socket.emitted.length = 0;
    await useCallStore.getState().toggleCamera();
    assert(
      useCallStore.getState().isCameraOn === true &&
        offerVideoSender.replacedTracks.length === 1 &&
        offerVideoSender.track?.kind === "video" &&
        calleePc.callOrder.filter((c) => c.action === "addTrack").length === calleeAddTrackBefore &&
        offerVideoSender.setParametersCalls.at(-1)?.encodings?.[0]?.maxBitrate ===
          VIDEO_MAX_BITRATE_BPS &&
        ctx.socket.emitted.some(
          (e) =>
            e.event === "call:signal" &&
            e.payload.data?.kind === "media-state" &&
            e.payload.data?.cameraOn === true
        ),
      "Callee who answered with camera off enables camera via replaceTrack (not addTrack) and re-applies bitrate cap"
    );

    const lateTrack = offerVideoSender.track;
    useAuthStore.getState().clearAuth();
    assert(
      useCallStore.getState().status === CALL_STATES.IDLE &&
        lateTrack?.stopped === true &&
        ctx.remoteVideoEl.srcObject === null &&
        ctx.localVideoEl.srcObject === null &&
        ctx.audioEl.srcObject === null,
      "Logout resets video call state, stops late-enabled video track, and clears all media elements"
    );
  }

  // 2b. Audio-only call never creates a video transceiver
  console.log("\nTEST 2b: Audio-only call creates no video transceiver");
  {
    const ctxAudio = setup({ authUser: PEER_A });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxAudio.socket.trigger("call:ringing", { callId: "aud_no_vid" });
    await useCallStore.getState().handleCallAccepted({ callId: "aud_no_vid" });
    const pcAud = ctxAudio.env.peerConnections[0];
    assert(
      pcAud.addTransceiverCalls.length === 0 &&
        pcAud.getTransceivers().every((t) => t.receiver?.track?.kind !== "video"),
      "Audio-only call does not create any video transceiver"
    );
    useCallStore.getState().hangUp();
  }

  // 3. Camera denied falls back to audio-only + toast (and can enable camera later); mic denied ends call
  console.log("\nTEST 3: Camera fallback (with later camera enable) vs mic denied");
  {
    let allowCameraNow = false;
    const ctxFallback = setup({
      authUser: PEER_A,
      getUserMediaImpl: async (constraints, env) => {
        if (constraints.video && !allowCameraNow) {
          const err = new Error("No camera");
          err.name = "NotAllowedError";
          throw err;
        }
        const tracks = [];
        if (constraints.audio) tracks.push(new env.FakeTrack("audio"));
        if (constraints.video) tracks.push(new env.FakeTrack("video", "user"));
        return new env.FakeStream(tracks);
      },
    });
    useCallStore.getState().startVideoCall(PEER_B);
    ctxFallback.socket.trigger("call:ringing", { callId: "vid_fb" });
    await useCallStore.getState().handleCallAccepted({ callId: "vid_fb" });
    const fbPc = ctxFallback.env.peerConnections[0];
    const fbTransceiver = fbPc.getTransceivers().find((t) => t.receiver?.track?.kind === "video");
    assert(
      useCallStore.getState().status === CALL_STATES.CONNECTING &&
        useCallStore.getState().isCameraOn === false &&
        ctxFallback.env.mediaRequests.length === 2 &&
        fbPc.addTransceiverCalls.some((c) => c.kind === "video" && c.direction === "sendrecv") &&
        fbTransceiver?.direction === "sendrecv" &&
        ctxFallback.infos.some((m) => m.toLowerCase().includes("camera is unavailable")),
      "Camera denial falls back to audio-only with sendrecv video transceiver and toast"
    );

    // Camera becomes available later -> toggleCamera enables it via replaceTrack without addTrack
    allowCameraNow = true;
    const fbAddTracksBefore = fbPc.callOrder.filter((c) => c.action === "addTrack").length;
    await useCallStore.getState().toggleCamera();
    assert(
      useCallStore.getState().isCameraOn === true &&
        fbTransceiver.sender.replacedTracks.length === 1 &&
        fbTransceiver.sender.track?.kind === "video" &&
        fbPc.callOrder.filter((c) => c.action === "addTrack").length === fbAddTracksBefore &&
        fbTransceiver.sender.setParametersCalls.at(-1)?.encodings?.[0]?.maxBitrate ===
          VIDEO_MAX_BITRATE_BPS,
      "Camera-denied fallback can enable camera later via replaceTrack and re-apply bitrate cap"
    );
    const fbLateVideoTrack = fbTransceiver.sender.track;
    useCallStore.getState().hangUp();
    assert(
      fbLateVideoTrack.stopped === true && fbPc.closed,
      "Hanging up stops late-enabled camera track from fallback call"
    );

    const ctxMicDenied = setup({
      authUser: PEER_A,
      getUserMediaImpl: async () => {
        const err = new Error("Mic denied");
        err.name = "NotAllowedError";
        throw err;
      },
    });
    useCallStore.getState().startVideoCall(PEER_B);
    ctxMicDenied.socket.trigger("call:ringing", { callId: "vid_mic_deny" });
    await useCallStore.getState().handleCallAccepted({ callId: "vid_mic_deny" });
    assert(
      useCallStore.getState().status === CALL_STATES.ENDED &&
        ctxMicDenied.socket.emitted.some(
          (e) => e.event === "call:end" && e.payload.callId === "vid_mic_deny"
        ) &&
        ctxMicDenied.errors.some((m) => m.toLowerCase().includes("microphone")),
      "Mic denial on fallback ends video call cleanly with toast"
    );
  }

  // 4. Debug stats log video bitrate & inbound video bytes without SDP or IPs
  console.log("\nTEST 4: Video debug diagnostics (bitrate + inbound video bytes)");
  {
    const ctxDbg = setup({
      authUser: PEER_A,
      debugEnabled: true,
      statsIntervalMs: 25,
    });
    useCallStore.getState().startVideoCall(PEER_B);
    ctxDbg.socket.trigger("call:ringing", { callId: "vid_dbg" });
    await useCallStore.getState().handleCallAccepted({ callId: "vid_dbg" });
    const pc = ctxDbg.env.peerConnections[0];
    pc.statsReports = [
      { id: "vin", type: "inbound-rtp", kind: "video", bytesReceived: 8192, packetsReceived: 40 },
      { id: "vout", type: "outbound-rtp", kind: "video", bytesSent: 4096, packetsSent: 20 },
      { id: "lc", type: "local-candidate", candidateType: "relay", ip: "198.51.100.7" },
    ];
    pc.setConnState("connected");
    await new Promise((r) => setTimeout(r, 70));
    const statsLogs = ctxDbg.debugLogs.filter((l) => l.label === "Call stats");
    const serialized = JSON.stringify(ctxDbg.debugLogs);
    assert(
      statsLogs.length >= 1 &&
        statsLogs.at(-1).details?.videoBitrate?.configuredMaxBps === VIDEO_MAX_BITRATE_BPS &&
        statsLogs.at(-1).details?.inboundVideo?.bytesReceived === 8192 &&
        !serialized.includes("v=0-") &&
        !serialized.includes("198.51.100.7"),
      "Debug mode logs video bitrate and inbound video bytes without SDP or IPs"
    );
    useCallStore.getState().hangUp();
  }

  // 5. SSR UI checks: IncomingCallModal, CallScreen, MessageBubble & Sidebar video labels
  console.log("\nTEST 5: Video call UI & call history labels (SSR)");
  {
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
      const { default: IncomingCallModal } = await vite.ssrLoadModule(
        "/src/components/IncomingCallModal.jsx"
      );
      const { default: CallScreen } = await vite.ssrLoadModule(
        "/src/components/CallScreen.jsx"
      );
      const { default: MessageBubble } = await vite.ssrLoadModule(
        "/src/components/MessageBubble.jsx"
      );
      const { default: Sidebar } = await vite.ssrLoadModule(
        "/src/components/Sidebar.jsx"
      );
      const { useCallStore: ssrCallStore } = await vite.ssrLoadModule(
        "/src/store/useCallStore.js"
      );
      const { useAuthStore: ssrAuthStore } = await vite.ssrLoadModule(
        "/src/store/useAuthStore.js"
      );
      const { useFriendStore: ssrFriendStore } = await vite.ssrLoadModule(
        "/src/store/useFriendStore.js"
      );
      const { useChatStore: ssrChatStore } = await vite.ssrLoadModule(
        "/src/store/useChatStore.js"
      );

      // IncomingCallModal video mode
      ssrCallStore.setState({
        status: CALL_STATES.INCOMING_RINGING,
        mode: "video",
        peer: PEER_A,
      });
      const modalHtml = renderToStaticMarkup(React.createElement(IncomingCallModal));
      assert(
        modalHtml.includes("Incoming video call") &&
          modalHtml.includes("Answer with camera off") &&
          modalHtml.includes('aria-label="Accept video call"') &&
          modalHtml.includes('aria-label="Decline video call"'),
        "IncomingCallModal shows 'Incoming video call' and 'Answer with camera off'"
      );

      // CallScreen video mode: flip hidden when 1 cam, visible when 2 cams, avatar shown when remoteCameraOn=false
      ssrCallStore.setState({
        status: CALL_STATES.ACTIVE,
        mode: "video",
        peer: PEER_B,
        isCameraOn: true,
        remoteCameraOn: false,
        hasMultipleCameras: false,
        facingMode: "user",
        durationSeconds: 42,
      });
      const oneCamHtml = renderToStaticMarkup(React.createElement(CallScreen));
      assert(
        oneCamHtml.includes("00:42") &&
          oneCamHtml.includes("camera is off") &&
          oneCamHtml.includes("-scale-x-100") &&
          !oneCamHtml.includes('aria-label="Flip camera"'),
        "CallScreen video hides Flip camera for 1 camera, mirrors local preview, and shows avatar when peer camera is off"
      );

      ssrCallStore.setState({ hasMultipleCameras: true, remoteCameraOn: true });
      const twoCamHtml = renderToStaticMarkup(React.createElement(CallScreen));
      assert(
        twoCamHtml.includes('aria-label="Flip camera"'),
        "CallScreen video shows Flip camera when multiple cameras exist"
      );

      // Call history labels & Call back mode preservation
      ssrAuthStore.setState({ authUser: PEER_A, onlineUsers: [USER_B] });
      ssrFriendStore.setState({ friends: [PEER_B] });
      ssrCallStore.setState({ status: CALL_STATES.IDLE });

      const vComp = renderToStaticMarkup(
        React.createElement(MessageBubble, {
          message: {
            _id: "6b0000000000000000000001",
            senderId: USER_A,
            receiverId: USER_B,
            type: "call",
            call: { mode: "video", status: "completed", durationSeconds: 151 },
            createdAt: "2026-12-23T10:00:00.000Z",
          },
          isOwn: true,
          selectedUser: PEER_B,
        })
      );
      const vMissed = renderToStaticMarkup(
        React.createElement(MessageBubble, {
          message: {
            _id: "6b0000000000000000000002",
            senderId: USER_B,
            receiverId: USER_A,
            type: "call",
            call: { mode: "video", status: "missed", durationSeconds: 0 },
            createdAt: "2026-12-23T10:05:00.000Z",
          },
          isOwn: false,
          selectedUser: PEER_B,
        })
      );
      const vRejected = renderToStaticMarkup(
        React.createElement(MessageBubble, {
          message: {
            _id: "6b0000000000000000000003",
            senderId: USER_A,
            receiverId: USER_B,
            type: "call",
            call: { mode: "video", status: "rejected", durationSeconds: 0 },
            createdAt: "2026-12-23T10:10:00.000Z",
          },
          isOwn: true,
          selectedUser: PEER_B,
        })
      );
      const vCancelledCaller = renderToStaticMarkup(
        React.createElement(MessageBubble, {
          message: {
            _id: "6b0000000000000000000004",
            senderId: USER_A,
            receiverId: USER_B,
            type: "call",
            call: { mode: "video", status: "cancelled", durationSeconds: 0 },
            createdAt: "2026-12-23T10:15:00.000Z",
          },
          isOwn: true,
          selectedUser: PEER_B,
        })
      );
      const vMissedCaller = renderToStaticMarkup(
        React.createElement(MessageBubble, {
          message: {
            _id: "6b0000000000000000000005",
            senderId: USER_A,
            receiverId: USER_B,
            type: "call",
            call: { mode: "video", status: "missed", durationSeconds: 0 },
            createdAt: "2026-12-23T10:20:00.000Z",
          },
          isOwn: true,
          selectedUser: PEER_B,
        })
      );
      assert(
        vComp.includes("Video call 2:31") &&
          vComp.includes('data-call-mode="video"') &&
          vMissed.includes("Missed video call") &&
          vRejected.includes("Declined video call") &&
          vCancelledCaller.includes("Cancelled call") &&
          vMissedCaller.includes("No answer"),
        "MessageBubble renders all video call history labels and preserves Call back mode='video'"
      );

      ssrChatStore.setState({
        users: [
          {
            ...PEER_B,
            lastMessage: {
              _id: "6b0000000000000000000009",
              senderId: USER_B,
              receiverId: USER_A,
              type: "call",
              call: { mode: "video", status: "missed", durationSeconds: 0 },
              createdAt: "2026-12-23T10:25:00.000Z",
            },
          },
        ],
        selectedUser: null,
        isUsersLoading: false,
        unreadCounts: { [USER_B]: 1 },
      });
      const sidebarHtml = renderToStaticMarkup(React.createElement(Sidebar));
      assert(
        sidebarHtml.includes("Missed video call"),
        "Sidebar renders 'Missed video call' for video missed-call preview"
      );

      ssrCallStore.getState().resetCallState();
    } finally {
      React.useSyncExternalStore = origUseSyncExternalStore;
      await vite.close();
    }
  }

  useCallStore.getState().unsubscribeFromCallEvents();
  useCallStore.getState().resetCallState();

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

runTests().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exitCode = 1;
});
