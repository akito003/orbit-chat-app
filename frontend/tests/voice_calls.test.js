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
      this.remoteDescription = null;
      this.localDescription = null;
      this.addedTracks = [];
      this.addedCandidates = [];
      this.closed = false;
      this.onicecandidate = null;
      this.ontrack = null;
      this.onconnectionstatechange = null;
      peerConnections.push(this);
    }
    addTrack(track) {
      this.addedTracks.push(track);
    }
    async createOffer() {
      return { type: "offer", sdp: "v=0-fake-offer" };
    }
    async createAnswer() {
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
    close() {
      this.closed = true;
    }
    setConnState(next) {
      this.connectionState = next;
      this.onconnectionstatechange?.();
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
  return {
    get starts() {
      return starts;
    },
    get stops() {
      return stops;
    },
    start() {
      starts += 1;
    },
    stop() {
      stops += 1;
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
  } = {}) {
    useCallStore.getState().unsubscribeFromCallEvents();
    useCallStore.getState().resetCallState();

    const env = createFakeMediaEnv();
    const ringtone = createRingtoneSpy();
    const errors = [];
    const infos = [];
    let iceFetchCount = 0;

    const audioEl = {
      srcObject: null,
      playCalled: false,
      play() {
        this.playCalled = true;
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
      forceTurnRelay: () => forceTurnRelay,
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
        headerSrc.includes("disabled={!canVoiceCall}") &&
        headerSrc.includes('handleCallClick("Video")'),
      "ChatHeader wires voice button (friend+online+idle guard) and leaves video button unchanged"
    );
    assert(
      modalSrc.includes('aria-label="Accept voice call"') &&
        modalSrc.includes('aria-label="Decline voice call"') &&
        screenSrc.includes('aria-label="End call"') &&
        screenSrc.includes("Calling...") &&
        screenSrc.includes("Connecting..."),
      "IncomingCallModal and CallScreen expose required accessibility labels and statuses"
    );
    assert(
      appSrc.includes("<audio ref={remoteAudioRef} autoPlay playsInline") &&
        appSrc.includes("<IncomingCallModal />") &&
        appSrc.includes("<CallScreen />") &&
        envExampleSrc.includes("VITE_FORCE_TURN_RELAY="),
      "App mounts hidden <audio> + call overlays and frontend/.env.example lists VITE_FORCE_TURN_RELAY"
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
