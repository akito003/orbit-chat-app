/**
 * Automated Verification Suite for Frontend 1:1 Voice Calls:
 * - useCallStore state machine transitions, illegal-transition & wrong-callId guards
 * - WebRTC callManager (ICE fetch, getUserMedia, offer/answer, ICE candidate queueing,
 *   VITE_FORCE_TURN_RELAY, connectionState failed, cleanup on every end path)
 * - Ringtone start/stop, Socket.IO disconnect survival while active, logout & unload cleanup
 * - UI wiring checks for ChatHeader, IncomingCallModal, CallScreen, App, and .env.example
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { useAuthStore } from "../src/store/useAuthStore.js";
import { CALL_STATES, useCallStore } from "../src/store/useCallStore.js";
import { createWebRtcCallManager } from "../src/lib/callManager.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const USER_A = "65000000000000000000000a";
const USER_B = "65000000000000000000000b";
const PEER_A = { _id: USER_A, fullName: "Alice", profilePic: "https://cdn.example/a.png" };
const PEER_B = { _id: USER_B, fullName: "Bob", profilePic: "https://cdn.example/b.png" };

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
    id: `sock_${Math.random().toString(36).slice(2, 8)}`,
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

function createFakeMediaEnv() {
  const tracks = [];
  const peerConnections = [];

  class FakeTrack {
    constructor(kind = "audio") {
      this.kind = kind;
      this.enabled = true;
      this.stopped = false;
    }
    stop() {
      this.stopped = true;
    }
  }

  class FakeStream {
    constructor() {
      this.tracks = [new FakeTrack("audio")];
      tracks.push(...this.tracks);
    }
    getTracks() {
      return this.tracks;
    }
    getAudioTracks() {
      return this.tracks;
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
      this.addedTracks = [];
      this.addedCandidates = [];
      this.callOrder = [];
      this.closed = false;
      this.onicecandidate = null;
      this.oniceconnectionstatechange = null;
      this.onsignalingstatechange = null;
      this.ontrack = null;
      this.onconnectionstatechange = null;
      this.statsReports = [];
      peerConnections.push(this);
    }
    addTrack(track) {
      this.callOrder.push({ action: "addTrack", kind: track.kind, enabled: track.enabled });
      this.addedTracks.push(track);
    }
    async createOffer() {
      this.callOrder.push({ action: "createOffer" });
      return { type: "offer", sdp: "v=0-fake-offer" };
    }
    async createAnswer() {
      this.callOrder.push({ action: "createAnswer" });
      return { type: "answer", sdp: "v=0-fake-answer" };
    }
    async setLocalDescription(desc) {
      this.localDescription = desc;
    }
    async setRemoteDescription(desc) {
      this.remoteDescription = desc;
    }
    async addIceCandidate(candidate) {
      this.addedCandidates.push(candidate);
    }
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
    setIceConnState(next) {
      this.iceConnectionState = next;
      this.oniceconnectionstatechange?.();
    }
    setSignalingState(next) {
      this.signalingState = next;
      this.onsignalingstatechange?.();
    }
  }

  return {
    tracks,
    peerConnections,
    FakeStream,
    FakeRTCPeerConnection,
  };
}

function createRingtoneSpy() {
  let starts = 0;
  let stops = 0;
  let resumes = 0;
  return {
    get starts() {
      return starts;
    },
    get stops() {
      return stops;
    },
    get resumes() {
      return resumes;
    },
    start() {
      starts += 1;
    },
    stop() {
      stops += 1;
    },
    async resume() {
      resumes += 1;
      return true;
    },
  };
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: FRONTEND 1:1 VOICE CALLS TEST SUITE");
  console.log("=================================================");

  function setupTestEnv({
    authUser = PEER_A,
    iceServers = [{ urls: "stun:stun.cloudflare.com:3478" }],
    forceTurnRelay = false,
    getUserMediaImpl,
    getMediaStreamCtor,
    debugEnabled = false,
    debugLog,
    statsIntervalMs = 2000,
    playImpl,
    resumeAudioContext,
  } = {}) {
    useCallStore.getState().unsubscribeFromCallEvents();
    useCallStore.getState().resetCallState();

    const env = createFakeMediaEnv();
    const ringtone = createRingtoneSpy();
    const errors = [];
    const infos = [];
    const debugLogs = [];
    let iceFetchCount = 0;

    const audioEl = {
      srcObject: null,
      muted: true,
      volume: 0,
      autoplay: false,
      playsInline: false,
      playCount: 0,
      get playCalled() {
        return this.playCount > 0;
      },
      play() {
        this.playCount += 1;
        if (typeof playImpl === "function") {
          return playImpl(this.playCount, this);
        }
        return Promise.resolve();
      },
    };

    const manager = createWebRtcCallManager({
      fetchIceServers: async () => {
        iceFetchCount += 1;
        return iceServers;
      },
      getUserMediaFn: getUserMediaImpl || (async () => new env.FakeStream()),
      getPeerConnectionCtor: () => env.FakeRTCPeerConnection,
      getMediaStreamCtor,
      forceTurnRelay: () => forceTurnRelay,
      debugEnabled: () => debugEnabled,
      debugLog: debugLog || ((label, details) => debugLogs.push({ label, details })),
      statsIntervalMs,
      resumeAudioContext,
    });
    manager.registerAudioElement(audioEl);

    const socket = createMockSocket();
    useAuthStore.setState({ authUser, socket, onlineUsers: [USER_A, USER_B] });

    useCallStore.getState()._configureDeps({
      manager,
      ringtone,
      toastError: (msg) => errors.push(msg),
      toastInfo: (msg) => infos.push(msg),
    });
    useCallStore.getState().subscribeToCallEvents();

    return {
      env,
      manager,
      ringtone,
      errors,
      infos,
      debugLogs,
      socket,
      audioEl,
      getIceFetchCount: () => iceFetchCount,
    };
  }

  // 1. Outgoing happy path + ICE queueing + Socket.IO disconnect survival + mute + hangup
  console.log("\nTEST 1: Outgoing happy path, ICE queueing, disconnect survival, mute & hangup");
  {
    const ctx = setupTestEnv({ authUser: PEER_A });
    const started = useCallStore.getState().startVoiceCall(PEER_B);
    assert(
      started &&
        useCallStore.getState().status === CALL_STATES.OUTGOING_RINGING &&
        ctx.socket.emitted.some(
          (e) => e.event === "call:invite" && e.payload.toUserId === USER_B && e.payload.mode === "audio"
        ),
      "startVoiceCall transitions to outgoing_ringing and emits call:invite"
    );

    ctx.socket.trigger("call:ringing", { callId: "call_1" });
    assert(
      useCallStore.getState().callId === "call_1",
      "call:ringing assigns callId"
    );

    // Wrong callId events are ignored
    ctx.socket.trigger("call:accepted", { callId: "wrong_id" });
    ctx.socket.trigger("call:ended", { callId: "wrong_id", reason: "hangup" });
    ctx.socket.trigger("call:rejected", { callId: "wrong_id" });
    assert(
      useCallStore.getState().status === CALL_STATES.OUTGOING_RINGING &&
        useCallStore.getState().callId === "call_1",
      "Events for wrong callId are ignored cleanly"
    );

    // Illegal transition (e.g. call:cancelled on caller) is ignored
    ctx.socket.trigger("call:cancelled", { callId: "call_1" });
    assert(
      useCallStore.getState().status === CALL_STATES.OUTGOING_RINGING,
      "Illegal transition call:cancelled on caller is ignored"
    );

    // Callee accepts -> caller transitions to connecting, fetches ICE, gets mic, emits offer
    await useCallStore.getState().handleCallAccepted({ callId: "call_1" });
    const pc = ctx.env.peerConnections[0];
    assert(
      useCallStore.getState().status === CALL_STATES.CONNECTING &&
        ctx.getIceFetchCount() === 1 &&
        Boolean(pc) &&
        ctx.socket.emitted.some(
          (e) =>
            e.event === "call:signal" &&
            e.payload.callId === "call_1" &&
            e.payload.data?.type === "offer"
        ),
      "call:accepted fetches ICE, creates RTCPeerConnection, and emits offer"
    );

    // ICE candidate arriving BEFORE remote answer must be queued, not immediately applied
    await useCallStore.getState().handleCallSignal({
      callId: "call_1",
      data: { candidate: "cand_before_answer", sdpMid: "0", sdpMLineIndex: 0 },
    });
    assert(
      pc.addedCandidates.length === 0 &&
        ctx.manager._state().queuedCandidatesCount === 1,
      "Incoming ICE candidate is queued until remote description is set"
    );

    // Receive answer -> sets remote description and flushes queued ICE candidate
    await useCallStore.getState().handleCallSignal({
      callId: "call_1",
      data: { type: "answer", sdp: "v=0-remote-answer" },
    });
    assert(
      pc.remoteDescription?.type === "answer" &&
        pc.addedCandidates.length === 1 &&
        pc.addedCandidates[0].candidate === "cand_before_answer" &&
        ctx.manager._state().queuedCandidatesCount === 0,
      "Setting remote answer flushes queued ICE candidates"
    );

    // Remote track attaches to hidden <audio> element
    const fakeRemoteStream = { id: "remote_stream_1" };
    pc.ontrack?.({ streams: [fakeRemoteStream] });
    assert(
      ctx.audioEl.srcObject === fakeRemoteStream && ctx.audioEl.playCalled,
      "Remote audio track attaches to hidden <audio> element"
    );

    // WebRTC connected -> active + duration timer runs
    pc.setConnState("connected");
    assert(
      useCallStore.getState().status === CALL_STATES.ACTIVE,
      "connectionState 'connected' transitions call to active"
    );

    // Socket.IO disconnect during active call must NOT end the call
    ctx.socket.trigger("disconnect");
    await new Promise((r) => setTimeout(r, 1100));
    assert(
      useCallStore.getState().status === CALL_STATES.ACTIVE &&
        useCallStore.getState().durationSeconds >= 1 &&
        !pc.closed,
      "Socket.IO disconnect during active call keeps call active and timer running"
    );

    // Mute toggle disables mic track
    useCallStore.getState().toggleMute();
    assert(
      useCallStore.getState().isMuted === true &&
        ctx.env.tracks[0].enabled === false,
      "Mute toggle disables local microphone track"
    );
    useCallStore.getState().toggleMute();
    assert(
      useCallStore.getState().isMuted === false &&
        ctx.env.tracks[0].enabled === true,
      "Unmuting re-enables local microphone track"
    );

    // Reconnect socket and hang up -> sends call:end, stops tracks, closes pc
    ctx.socket.trigger("connect");
    useCallStore.getState().hangUp();
    assert(
      useCallStore.getState().status === CALL_STATES.ENDED &&
        useCallStore.getState().endedReason === "hangup" &&
        ctx.socket.emitted.some((e) => e.event === "call:end" && e.payload.callId === "call_1") &&
        ctx.env.tracks.every((t) => t.stopped) &&
        pc.closed &&
        ctx.audioEl.srcObject === null,
      "hangUp emits call:end, stops all mic tracks, closes RTCPeerConnection, and detaches audio"
    );
  }

  // 2. Incoming happy path (ringtone, accept, queued offer/ICE, remote hangup)
  console.log("\nTEST 2: Incoming happy path (ringtone, accept, answer, remote hangup)");
  {
    const ctx = setupTestEnv({ authUser: PEER_B });
    ctx.socket.trigger("call:incoming", {
      callId: "call_in_1",
      mode: "audio",
      from: PEER_A,
    });
    assert(
      useCallStore.getState().status === CALL_STATES.INCOMING_RINGING &&
        useCallStore.getState().peer?._id === USER_A &&
        ctx.ringtone.starts === 1,
      "call:incoming enters incoming_ringing and starts Web Audio ringtone"
    );

    const accepted = await useCallStore.getState().acceptCall();
    const pc = ctx.env.peerConnections[0];
    assert(
      accepted &&
        ctx.ringtone.stops >= 1 &&
        useCallStore.getState().status === CALL_STATES.CONNECTING &&
        ctx.socket.emitted.some((e) => e.event === "call:accept" && e.payload.callId === "call_in_1"),
      "acceptCall stops ringtone, acquires mic/ICE, and emits call:accept"
    );

    await useCallStore.getState().handleCallSignal({
      callId: "call_in_1",
      data: { type: "offer", sdp: "v=0-caller-offer" },
    });
    assert(
      pc.remoteDescription?.type === "offer" &&
        ctx.socket.emitted.some(
          (e) =>
            e.event === "call:signal" &&
            e.payload.callId === "call_in_1" &&
            e.payload.data?.type === "answer"
        ),
      "Callee handles incoming offer and emits answer via call:signal"
    );

    pc.setConnState("connected");
    ctx.socket.trigger("call:ended", { callId: "call_in_1", reason: "hangup" });
    assert(
      useCallStore.getState().status === CALL_STATES.ENDED &&
        ctx.env.tracks.every((t) => t.stopped) &&
        pc.closed &&
        ctx.infos.some((m) => m.includes("Call ended")),
      "Remote hangup cleans up tracks/pc and shows toast"
    );
  }

  // 3. Reject, cancel, handled, missed, busy/offline/not_friends
  console.log("\nTEST 3: Reject, cancel, handled, missed & unavailable states");
  {
    // Callee rejects
    const ctxReject = setupTestEnv({ authUser: PEER_B });
    ctxReject.socket.trigger("call:incoming", {
      callId: "call_rej",
      mode: "audio",
      from: PEER_A,
    });
    useCallStore.getState().declineCall();
    assert(
      useCallStore.getState().status === CALL_STATES.ENDED &&
        useCallStore.getState().endedReason === "rejected" &&
        ctxReject.ringtone.stops >= 1 &&
        ctxReject.socket.emitted.some((e) => e.event === "call:reject" && e.payload.callId === "call_rej"),
      "declineCall stops ringtone and emits call:reject"
    );

    // Caller receives call:rejected
    const ctxCallerRej = setupTestEnv({ authUser: PEER_A });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxCallerRej.socket.trigger("call:ringing", { callId: "call_rej_2" });
    ctxCallerRej.socket.trigger("call:rejected", { callId: "call_rej_2" });
    assert(
      useCallStore.getState().status === CALL_STATES.ENDED &&
        ctxCallerRej.infos.some((m) => m.includes("declined")),
      "Caller handles call:rejected with toast and ended state"
    );

    // Caller cancels while outgoing_ringing
    const ctxCancel = setupTestEnv({ authUser: PEER_A });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxCancel.socket.trigger("call:ringing", { callId: "call_can" });
    useCallStore.getState().hangUp();
    assert(
      useCallStore.getState().status === CALL_STATES.ENDED &&
        useCallStore.getState().endedReason === "cancelled" &&
        ctxCancel.socket.emitted.some((e) => e.event === "call:cancel" && e.payload.callId === "call_can"),
      "hangUp while outgoing_ringing emits call:cancel"
    );

    // Callee receives call:cancelled & call:handled & missed
    const ctxInDismiss = setupTestEnv({ authUser: PEER_B });
    ctxInDismiss.socket.trigger("call:incoming", { callId: "c1", mode: "audio", from: PEER_A });
    ctxInDismiss.socket.trigger("call:cancelled", { callId: "c1" });
    assert(
      useCallStore.getState().endedReason === "cancelled" &&
        ctxInDismiss.ringtone.stops >= 1,
      "call:cancelled dismisses incoming call and stops ringtone"
    );

    useCallStore.getState().resetCallState();
    ctxInDismiss.socket.trigger("call:incoming", { callId: "c2", mode: "audio", from: PEER_A });
    ctxInDismiss.socket.trigger("call:handled", { callId: "c2" });
    assert(
      useCallStore.getState().status === CALL_STATES.IDLE,
      "call:handled dismisses ringing modal immediately to idle"
    );

    ctxInDismiss.socket.trigger("call:incoming", { callId: "c3", mode: "audio", from: PEER_A });
    ctxInDismiss.socket.trigger("call:ended", { callId: "c3", reason: "missed" });
    assert(
      useCallStore.getState().status === CALL_STATES.ENDED &&
        useCallStore.getState().endedReason === "missed" &&
        ctxInDismiss.errors.some((m) => m.includes("Missed")),
      "Missed call:ended dismisses ringing modal and shows toast"
    );

    // Busy / offline / not_friends
    for (const [reason, expected] of [
      ["busy", "another call"],
      ["offline", "offline"],
      ["not_friends", "friends"],
    ]) {
      const ctxU = setupTestEnv({ authUser: PEER_A });
      useCallStore.getState().startVoiceCall(PEER_B);
      ctxU.socket.trigger("call:unavailable", { reason });
      assert(
        useCallStore.getState().status === CALL_STATES.ENDED &&
          useCallStore.getState().endedReason === reason &&
          ctxU.errors.some((m) => m.toLowerCase().includes(expected)),
        `call:unavailable reason='${reason}' ends call with clear toast`
      );
    }
  }

  // 4. Permission denied, connectionState failed, TURN relay flag, logout & unload cleanup
  console.log("\nTEST 4: Permission denied, connection failed, TURN relay & cleanup paths");
  {
    // Callee mic permission denied -> sends call:reject + toast
    const ctxDeniedIn = setupTestEnv({
      authUser: PEER_B,
      getUserMediaImpl: async () => {
        const err = new Error("Denied");
        err.name = "NotAllowedError";
        throw err;
      },
    });
    ctxDeniedIn.socket.trigger("call:incoming", {
      callId: "call_deny_in",
      mode: "audio",
      from: PEER_A,
    });
    const okIn = await useCallStore.getState().acceptCall();
    assert(
      !okIn &&
        useCallStore.getState().status === CALL_STATES.ENDED &&
        ctxDeniedIn.socket.emitted.some((e) => e.event === "call:reject" && e.payload.callId === "call_deny_in") &&
        ctxDeniedIn.errors.some((m) => m.toLowerCase().includes("permission denied")),
      "Callee mic permission denied sends call:reject and shows toast"
    );

    // Caller mic permission denied after accepted -> sends call:end + toast
    const ctxDeniedOut = setupTestEnv({
      authUser: PEER_A,
      getUserMediaImpl: async () => {
        const err = new Error("Denied");
        err.name = "NotAllowedError";
        throw err;
      },
    });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxDeniedOut.socket.trigger("call:ringing", { callId: "call_deny_out" });
    await useCallStore.getState().handleCallAccepted({ callId: "call_deny_out" });
    assert(
      useCallStore.getState().status === CALL_STATES.ENDED &&
        ctxDeniedOut.socket.emitted.some((e) => e.event === "call:end" && e.payload.callId === "call_deny_out") &&
        ctxDeniedOut.errors.some((m) => m.toLowerCase().includes("permission denied")),
      "Caller mic permission denied sends call:end and shows toast"
    );

    // connectionState === "failed" + forceTurnRelay=true
    const ctxFail = setupTestEnv({ authUser: PEER_A, forceTurnRelay: true });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxFail.socket.trigger("call:ringing", { callId: "call_fail" });
    await useCallStore.getState().handleCallAccepted({ callId: "call_fail" });
    const pcFail = ctxFail.env.peerConnections[0];
    assert(
      pcFail.config?.iceTransportPolicy === "relay",
      "VITE_FORCE_TURN_RELAY=true sets iceTransportPolicy: 'relay'"
    );
    pcFail.setConnState("failed");
    assert(
      useCallStore.getState().status === CALL_STATES.ENDED &&
        pcFail.closed &&
        ctxFail.env.tracks.every((t) => t.stopped) &&
        ctxFail.errors.some((m) => m.toLowerCase().includes("failed")),
      "connectionState 'failed' ends call, stops tracks, closes pc, and shows toast"
    );

    // Logout via useAuthStore.clearAuth() cleans up active tracks and closes pc
    const ctxLogout = setupTestEnv({ authUser: PEER_A });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxLogout.socket.trigger("call:ringing", { callId: "call_logout" });
    await useCallStore.getState().handleCallAccepted({ callId: "call_logout" });
    const pcLogout = ctxLogout.env.peerConnections[0];
    useAuthStore.getState().clearAuth();
    assert(
      useCallStore.getState().status === CALL_STATES.IDLE &&
        useCallStore.getState().callId === null &&
        pcLogout.closed &&
        ctxLogout.env.tracks.every((t) => t.stopped),
      "clearAuth (logout) resets call store, closes RTCPeerConnection, and stops mic tracks"
    );
  }

  // 5. UI wiring & .env.example verification
  console.log("\nTEST 5: UI wiring & VITE_FORCE_TURN_RELAY env example");
  {
    const headerSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/components/ChatHeader.jsx"),
      "utf8"
    );
    const modalSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/components/IncomingCallModal.jsx"),
      "utf8"
    );
    const screenSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/components/CallScreen.jsx"),
      "utf8"
    );
    const appSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/App.jsx"),
      "utf8"
    );
    const envExampleSrc = fs.readFileSync(
      path.resolve(__dirname, "../.env.example"),
      "utf8"
    );

    assert(
      headerSrc.includes("startVoiceCall(selectedUser)") &&
        headerSrc.includes("startVideoCall(selectedUser)") &&
        headerSrc.includes("disabled={!canVoiceCall}"),
      "ChatHeader wires voice and video buttons with friend+online+idle guard"
    );
    assert(
      modalSrc.includes('"Accept voice call"') &&
        modalSrc.includes('"Decline voice call"') &&
        modalSrc.includes('"Accept video call"') &&
        modalSrc.includes('"Decline video call"') &&
        screenSrc.includes('aria-label="End call"') &&
        screenSrc.includes("Calling...") &&
        screenSrc.includes("Connecting..."),
      "IncomingCallModal and CallScreen expose required accessibility labels and statuses"
    );
    assert(
      appSrc.includes("ref={remoteAudioRef}") &&
        appSrc.includes("autoPlay") &&
        appSrc.includes("playsInline") &&
        appSrc.includes("useCallback") &&
        appSrc.includes("<IncomingCallModal />") &&
        appSrc.includes("<CallScreen />") &&
        screenSrc.includes("Tap to enable audio") &&
        envExampleSrc.includes("VITE_FORCE_TURN_RELAY=") &&
        envExampleSrc.includes("VITE_CALL_DEBUG="),
      "App mounts persistent hidden <audio> via callback ref, CallScreen has unlock button, and .env.example lists VITE_CALL_DEBUG"
    );
  }

  // 6. Audio path fixes: track ordering, ontrack fallback, autoplay rejection, survival & diagnostics
  console.log("\nTEST 6: Track ordering, ontrack fallback, play() rejection, survival & diagnostics");
  {
    // 6a. Caller track ordering: addTrack (enabled: true) strictly BEFORE createOffer
    const ctxCallerOrder = setupTestEnv({ authUser: PEER_A });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxCallerOrder.socket.trigger("call:ringing", { callId: "call_ord_c" });
    await useCallStore.getState().handleCallAccepted({ callId: "call_ord_c" });
    const pcCaller = ctxCallerOrder.env.peerConnections[0];
    const callerAddIdx = pcCaller.callOrder.findIndex((c) => c.action === "addTrack");
    const callerOfferIdx = pcCaller.callOrder.findIndex((c) => c.action === "createOffer");
    assert(
      callerAddIdx !== -1 &&
        callerOfferIdx !== -1 &&
        callerAddIdx < callerOfferIdx &&
        pcCaller.callOrder[callerAddIdx].enabled === true,
      "Caller adds enabled local audio track BEFORE createOffer"
    );

    // 6b. Callee track ordering: addTrack (enabled: true) strictly BEFORE createAnswer
    const ctxCalleeOrder = setupTestEnv({ authUser: PEER_B });
    ctxCalleeOrder.socket.trigger("call:incoming", {
      callId: "call_ord_in",
      mode: "audio",
      from: PEER_A,
    });
    await useCallStore.getState().acceptCall();
    await useCallStore.getState().handleCallSignal({
      callId: "call_ord_in",
      data: { type: "offer", sdp: "v=0-caller-offer" },
    });
    const pcCallee = ctxCalleeOrder.env.peerConnections[0];
    const calleeAddIdx = pcCallee.callOrder.findIndex((c) => c.action === "addTrack");
    const calleeAnswerIdx = pcCallee.callOrder.findIndex((c) => c.action === "createAnswer");
    assert(
      calleeAddIdx !== -1 &&
        calleeAnswerIdx !== -1 &&
        calleeAddIdx < calleeAnswerIdx &&
        pcCallee.callOrder[calleeAddIdx].enabled === true,
      "Callee adds enabled local audio track BEFORE createAnswer"
    );

    // 6c. ontrack fallback when event.streams is missing -> builds new MediaStream([event.track])
    class FakeMediaStream {
      constructor(tracksArg) {
        this.tracks = tracksArg;
      }
    }
    const ctxFallback = setupTestEnv({
      authUser: PEER_A,
      getMediaStreamCtor: () => FakeMediaStream,
    });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxFallback.socket.trigger("call:ringing", { callId: "call_fb" });
    await useCallStore.getState().handleCallAccepted({ callId: "call_fb" });
    const pcFb = ctxFallback.env.peerConnections[0];
    const remoteTrack = { kind: "audio", enabled: true, muted: false, readyState: "live" };
    pcFb.ontrack?.({ streams: [], track: remoteTrack });
    assert(
      ctxFallback.audioEl.srcObject instanceof FakeMediaStream &&
        ctxFallback.audioEl.srcObject.tracks[0] === remoteTrack &&
        ctxFallback.audioEl.muted === false &&
        ctxFallback.audioEl.volume === 1 &&
        ctxFallback.audioEl.autoplay === true &&
        ctxFallback.audioEl.playsInline === true &&
        ctxFallback.audioEl.playCalled,
      "ontrack builds fallback MediaStream([event.track]), sets audio properties, and calls play()"
    );

    // Re-registering null then a fresh element re-attaches existing remoteStream without losing it
    const savedStream = ctxFallback.audioEl.srcObject;
    ctxFallback.manager.registerAudioElement(null);
    const replacementEl = {
      srcObject: null,
      muted: true,
      volume: 0,
      autoplay: false,
      playsInline: false,
      playCount: 0,
      play() {
        this.playCount += 1;
        return Promise.resolve();
      },
    };
    ctxFallback.manager.registerAudioElement(replacementEl);
    assert(
      replacementEl.srcObject === savedStream &&
        replacementEl.muted === false &&
        replacementEl.volume === 1 &&
        replacementEl.playCount === 1,
      "Re-registering audio element preserves and re-attaches active remote stream"
    );

    // 6d. Autoplay play() rejection (NotAllowedError) -> audioPlaybackBlocked -> enableRemoteAudio()
    let audioCtxResumed = 0;
    let shouldBlockPlay = true;
    const ctxAutoplay = setupTestEnv({
      authUser: PEER_A,
      resumeAudioContext: async () => {
        audioCtxResumed += 1;
      },
      playImpl: () => {
        if (shouldBlockPlay) {
          const err = new Error("Autoplay blocked");
          err.name = "NotAllowedError";
          return Promise.reject(err);
        }
        return Promise.resolve();
      },
    });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxAutoplay.socket.trigger("call:ringing", { callId: "call_ap" });
    await useCallStore.getState().handleCallAccepted({ callId: "call_ap" });
    const pcAp = ctxAutoplay.env.peerConnections[0];
    pcAp.ontrack?.({ streams: [{ id: "remote_ap" }] });
    await new Promise((r) => setTimeout(r, 10));
    assert(
      useCallStore.getState().audioPlaybackBlocked === true,
      "play() NotAllowedError sets audioPlaybackBlocked=true"
    );

    shouldBlockPlay = false;
    const unlockRes = await useCallStore.getState().enableRemoteAudio();
    assert(
      unlockRes?.ok === true &&
        useCallStore.getState().audioPlaybackBlocked === false &&
        ctxAutoplay.ringtone.resumes === 1 &&
        audioCtxResumed === 1 &&
        ctxAutoplay.audioEl.playCount >= 2,
      "enableRemoteAudio() calls play(), resumes Web Audio context, and clears blocked state"
    );

    // 6e. Debug diagnostics mode logs state changes, tracks, candidate pair type, and audio bytes without SDP
    const ctxDebug = setupTestEnv({
      authUser: PEER_A,
      debugEnabled: true,
      statsIntervalMs: 30,
    });
    useCallStore.getState().startVoiceCall(PEER_B);
    ctxDebug.socket.trigger("call:ringing", { callId: "call_dbg" });
    await useCallStore.getState().handleCallAccepted({ callId: "call_dbg" });
    const pcDbg = ctxDebug.env.peerConnections[0];
    pcDbg.statsReports = [
      { id: "t1", type: "transport", selectedCandidatePairId: "cp1" },
      { id: "cp1", type: "candidate-pair", localCandidateId: "lc1", remoteCandidateId: "rc1", state: "succeeded", selected: true },
      { id: "lc1", type: "local-candidate", candidateType: "relay", ip: "198.51.100.1" },
      { id: "rc1", type: "remote-candidate", candidateType: "srflx", ip: "203.0.113.2" },
      { id: "in1", type: "inbound-rtp", kind: "audio", bytesReceived: 4096, packetsReceived: 120 },
      { id: "out1", type: "outbound-rtp", kind: "audio", bytesSent: 2048, packetsSent: 60 },
    ];
    pcDbg.setSignalingState("have-local-offer");
    pcDbg.setIceConnState("connected");
    pcDbg.ontrack?.({
      streams: [{ id: "remote_dbg" }],
      track: { kind: "audio", enabled: true, muted: false, readyState: "live" },
    });
    await new Promise((r) => setTimeout(r, 80));
    const serializedLogs = JSON.stringify(ctxDebug.debugLogs);
    const statsLog = ctxDebug.debugLogs.find((l) => l.label === "Call stats");
    assert(
      ctxDebug.debugLogs.some((l) => l.label === "Local track added") &&
        ctxDebug.debugLogs.some((l) => l.label === "Remote track event") &&
        ctxDebug.debugLogs.some((l) => l.label === "ICE connection state change") &&
        ctxDebug.debugLogs.some((l) => l.label === "Signaling state change") &&
        statsLog?.details?.candidatePair?.localType === "relay" &&
        statsLog?.details?.candidatePair?.remoteType === "srflx" &&
        statsLog?.details?.inboundAudio?.bytesReceived === 4096 &&
        statsLog?.details?.outboundAudio?.bytesSent === 2048 &&
        !serializedLogs.includes("v=0-") &&
        !serializedLogs.includes("198.51.100.1") &&
        !serializedLogs.includes("203.0.113.2"),
      "Debug mode logs ICE/signaling/track events, candidate pair type, and audio bytes without SDP or IPs"
    );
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
