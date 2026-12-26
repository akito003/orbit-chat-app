import { create } from "zustand";
import toast from "react-hot-toast";
import { useAuthStore } from "./useAuthStore.js";
import { defaultWebRtcCallManager } from "../lib/callManager.js";
import { DEFAULT_USER_DISPLAY_NAME } from "../lib/brand.js";

export const CALL_STATES = Object.freeze({
  IDLE: "idle",
  OUTGOING_RINGING: "outgoing_ringing",
  INCOMING_RINGING: "incoming_ringing",
  CONNECTING: "connecting",
  ACTIVE: "active",
  ENDED: "ended",
});

export const ALLOWED_TRANSITIONS = Object.freeze({
  idle: new Set(["outgoing_ringing", "incoming_ringing"]),
  outgoing_ringing: new Set(["connecting", "ended", "idle"]),
  incoming_ringing: new Set(["connecting", "ended", "idle"]),
  connecting: new Set(["active", "ended", "idle"]),
  active: new Set(["ended", "idle"]),
  ended: new Set(["idle", "outgoing_ringing", "incoming_ringing"]),
});

const ENDED_RESET_DELAY_MS = 1200;

const INITIAL_CALL_STATE = {
  status: CALL_STATES.IDLE,
  callId: null,
  role: null,
  peer: null,
  mode: "audio",
  isMuted: false,
  isCameraOn: false,
  remoteCameraOn: false,
  hasMultipleCameras: false,
  facingMode: "user",
  durationSeconds: 0,
  audioPlaybackBlocked: false,
  endedReason: null,
  error: null,
};

const UNAVAILABLE_MESSAGES = {
  offline: "User is offline.",
  busy: "User is currently on another call.",
  not_friends: "You can only call accepted friends.",
};

const ENDED_MESSAGES = {
  missed: "Missed call.",
  hangup: "Call ended.",
  disconnected: "Call ended — connection lost.",
  unfriended: "Call ended — friendship removed.",
};

let webrtcManager = defaultWebRtcCallManager;
let ringtonePlayer = null;
let ringtonePromise = null;
let ringtoneStartPending = false;
let notify = (message, opts) => toast.error(message, opts);
let notifyInfo = (message, opts) => toast(message, opts);

function getRingtonePlayer() {
  if (ringtonePlayer) return Promise.resolve(ringtonePlayer);
  if (!ringtonePromise) {
    ringtonePromise = import("../lib/ringtone.js")
      .then((mod) => {
        if (!ringtonePlayer) {
          ringtonePlayer = mod.createRingtonePlayer();
        }
        return ringtonePlayer;
      })
      .catch((err) => {
        ringtonePromise = null;
        console.error("Failed to load ringtone module:", err);
        return null;
      });
  }
  return ringtonePromise;
}

function startRingtone() {
  if (ringtonePlayer) {
    ringtonePlayer.start();
    return;
  }
  ringtoneStartPending = true;
  getRingtonePlayer().then((player) => {
    if (ringtoneStartPending && player) {
      ringtoneStartPending = false;
      player.start();
    }
  });
}

function stopRingtone() {
  ringtoneStartPending = false;
  ringtonePlayer?.stop?.();
}

async function resumeRingtone() {
  const player = ringtonePlayer || (await getRingtonePlayer());
  if (player?.resume) {
    await player.resume();
  }
}
let durationTimer = null;
let endedResetTimer = null;
let activeSocket = null;
let unloadHandlerAttached = false;
let callActionSeq = 0;

function canTransition(from, to) {
  return Boolean(ALLOWED_TRANSITIONS[from]?.has(to));
}

function sanitizePeer(peer) {
  if (!peer || !peer._id) return null;
  return {
    _id: peer._id,
    fullName: peer.fullName || DEFAULT_USER_DISPLAY_NAME,
    profilePic: peer.profilePic || "",
  };
}

function clearDurationTimer() {
  if (durationTimer) {
    clearInterval(durationTimer);
    durationTimer = null;
  }
}

function clearEndedResetTimer() {
  if (endedResetTimer) {
    clearTimeout(endedResetTimer);
    endedResetTimer = null;
  }
}

function startDurationTimer(get, set) {
  clearDurationTimer();
  durationTimer = setInterval(() => {
    const state = get();
    if (state.status !== CALL_STATES.ACTIVE) {
      clearDurationTimer();
      return;
    }
    set({ durationSeconds: state.durationSeconds + 1 });
  }, 1000);
}

function handlePageUnload() {
  stopRingtone();
  clearDurationTimer();
  webrtcManager.cleanup();
}

function attachUnloadListeners() {
  if (unloadHandlerAttached) return;
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return;
  }
  unloadHandlerAttached = true;
  window.addEventListener("beforeunload", handlePageUnload);
  window.addEventListener("pagehide", handlePageUnload);
}

function detachUnloadListeners() {
  if (!unloadHandlerAttached) return;
  if (typeof window === "undefined" || typeof window.removeEventListener !== "function") {
    return;
  }
  unloadHandlerAttached = false;
  window.removeEventListener("beforeunload", handlePageUnload);
  window.removeEventListener("pagehide", handlePageUnload);
}

export const useCallStore = create((set, get) => {
  function scheduleEndedReset() {
    clearEndedResetTimer();
    endedResetTimer = setTimeout(() => {
      endedResetTimer = null;
      if (get().status === CALL_STATES.ENDED) {
        set({ ...INITIAL_CALL_STATE });
      }
    }, ENDED_RESET_DELAY_MS);
    if (typeof endedResetTimer.unref === "function") {
      endedResetTimer.unref();
    }
  }

  function finishCall(reason, { error = null, skipEndedState = false } = {}) {
    callActionSeq += 1;
    stopRingtone();
    clearDurationTimer();
    clearEndedResetTimer();
    webrtcManager.cleanup();

    if (skipEndedState) {
      set({ ...INITIAL_CALL_STATE });
      return;
    }

    const currentStatus = get().status;
    if (!canTransition(currentStatus, CALL_STATES.ENDED)) {
      set({ ...INITIAL_CALL_STATE });
      return;
    }

    set({
      status: CALL_STATES.ENDED,
      audioPlaybackBlocked: false,
      endedReason: reason || null,
      error: error || null,
      isMuted: false,
      isCameraOn: false,
      remoteCameraOn: false,
      hasMultipleCameras: false,
      facingMode: "user",
    });
    scheduleEndedReset();
  }

  function makeWebRtcCallbacks() {
    return {
      emitSignal: (callId, data) => {
        const socket = useAuthStore.getState().socket;
        if (socket?.connected && get().callId === callId) {
          socket.emit("call:signal", { callId, data });
        }
      },
      onConnectionStateChange: (callId, connState) => {
        const current = get();
        if (current.callId !== callId) return;
        if (connState === "connected" && canTransition(current.status, CALL_STATES.ACTIVE)) {
          set({ status: CALL_STATES.ACTIVE, error: null });
          startDurationTimer(get, set);
        }
      },
      onConnectionFailed: (callId, message) => {
        const current = get();
        if (current.callId !== callId) return;
        const socket = useAuthStore.getState().socket;
        if (socket?.connected) {
          socket.emit("call:end", { callId });
        }
        notify(message || "Call connection failed.");
        finishCall("failed", { error: message || "Call connection failed." });
      },
      onAudioPlaybackStateChange: (callId, state) => {
        const current = get();
        if (callId && current.callId !== callId) return;
        set({ audioPlaybackBlocked: Boolean(state?.blocked) });
      },
      onCameraFallback: (callId, message) => {
        const current = get();
        if (current.callId !== callId) return;
        set({ isCameraOn: false });
        notifyInfo(message || "Camera is unavailable — continuing with voice only.");
      },
      onMediaCapabilities: (callId, caps) => {
        const current = get();
        if (current.callId !== callId) return;
        set({
          hasMultipleCameras: Boolean(caps?.hasMultipleCameras),
          ...(typeof caps?.cameraOn === "boolean" ? { isCameraOn: caps.cameraOn } : {}),
          ...(caps?.facingMode ? { facingMode: caps.facingMode } : {}),
        });
      },
      onRemoteMediaState: (callId, state) => {
        const current = get();
        if (current.callId !== callId) return;
        if (typeof state?.cameraOn === "boolean") {
          set({ remoteCameraOn: state.cameraOn });
        }
      },
    };
  }

  function startCall(peer, mode = "audio") {
    const current = get();
    if (!canTransition(current.status, CALL_STATES.OUTGOING_RINGING)) {
      return false;
    }

    const cleanPeer = sanitizePeer(peer);
    if (!cleanPeer) return false;

    const { authUser, socket } = useAuthStore.getState();
    if (!authUser?._id || !socket?.connected) {
      notify("Unable to place call while disconnected.");
      return false;
    }

    const normalizedMode = mode === "video" ? "video" : "audio";
    clearEndedResetTimer();
    clearDurationTimer();
    stopRingtone();
    callActionSeq += 1;

    set({
      status: CALL_STATES.OUTGOING_RINGING,
      callId: null,
      role: "caller",
      peer: cleanPeer,
      mode: normalizedMode,
      isMuted: false,
      isCameraOn: normalizedMode === "video",
      remoteCameraOn: normalizedMode === "video",
      hasMultipleCameras: false,
      facingMode: "user",
      durationSeconds: 0,
      audioPlaybackBlocked: false,
      endedReason: null,
      error: null,
    });

    socket.emit("call:invite", { toUserId: cleanPeer._id, mode: normalizedMode });
    return true;
  }

  return {
    ...INITIAL_CALL_STATE,

    // Dependency override hook for automated unit tests
    _configureDeps: ({ manager, ringtone, toastError, toastInfo } = {}) => {
      if (manager) webrtcManager = manager;
      if (ringtone) {
        ringtonePlayer = ringtone;
        ringtoneStartPending = false;
      }
      if (toastError) notify = toastError;
      if (toastInfo) notifyInfo = toastInfo;
    },

    registerAudioElement: (el) => {
      webrtcManager.registerAudioElement(el);
    },

    registerRemoteVideoElement: (el) => {
      webrtcManager.registerRemoteVideoElement?.(el);
    },

    registerLocalVideoElement: (el) => {
      webrtcManager.registerLocalVideoElement?.(el);
    },

    enableRemoteAudio: async () => {
      try {
        await resumeRingtone();
      } catch {
        // Ignore audio context resume failures
      }
      const res = await webrtcManager.enableRemoteAudio?.();
      if (res?.ok) {
        set({ audioPlaybackBlocked: false });
      }
      return res;
    },

    startVoiceCall: (peer) => startCall(peer, "audio"),

    startVideoCall: (peer) => startCall(peer, "video"),

    acceptCall: async ({ withCamera = true } = {}) => {
      const current = get();
      if (
        current.status !== CALL_STATES.INCOMING_RINGING ||
        current.role !== "callee" ||
        !current.callId
      ) {
        return false;
      }

      const callId = current.callId;
      const callMode = current.mode === "video" ? "video" : "audio";
      const startWithCamera = callMode === "video" && Boolean(withCamera);
      const mySeq = ++callActionSeq;
      stopRingtone();
      set({
        status: CALL_STATES.CONNECTING,
        isCameraOn: startWithCamera,
        error: null,
      });

      const result = await webrtcManager.startCalleeSession(
        callId,
        makeWebRtcCallbacks(),
        { mode: callMode, startWithCamera }
      );
      if (mySeq !== callActionSeq || get().callId !== callId) {
        return false;
      }

      const socket = useAuthStore.getState().socket;

      if (result?.aborted) {
        return false;
      }

      if (!result?.ok) {
        if (socket?.connected) {
          socket.emit("call:reject", { callId });
        }
        const msg = result?.message || "Unable to access microphone.";
        notify(msg);
        finishCall(result?.reason || "permission_denied", { error: msg });
        return false;
      }

      if (!socket?.connected) {
        notify("Connection lost before accepting call.");
        finishCall("disconnected", { error: "Connection lost." });
        return false;
      }

      socket.emit("call:accept", { callId });
      return true;
    },

    declineCall: () => {
      const current = get();
      if (
        current.status !== CALL_STATES.INCOMING_RINGING ||
        current.role !== "callee" ||
        !current.callId
      ) {
        return false;
      }

      const socket = useAuthStore.getState().socket;
      if (socket?.connected) {
        socket.emit("call:reject", { callId: current.callId });
      }
      finishCall("rejected");
      return true;
    },

    hangUp: () => {
      const current = get();
      if (
        current.status === CALL_STATES.IDLE ||
        current.status === CALL_STATES.ENDED
      ) {
        return false;
      }

      const socket = useAuthStore.getState().socket;

      if (current.status === CALL_STATES.INCOMING_RINGING) {
        return get().declineCall();
      }

      if (current.status === CALL_STATES.OUTGOING_RINGING) {
        if (current.callId && socket?.connected) {
          socket.emit("call:cancel", { callId: current.callId });
        }
        finishCall("cancelled");
        return true;
      }

      if (current.callId && socket?.connected) {
        socket.emit("call:end", { callId: current.callId });
      }
      finishCall("hangup");
      return true;
    },

    toggleMute: () => {
      const current = get();
      if (
        current.status !== CALL_STATES.CONNECTING &&
        current.status !== CALL_STATES.ACTIVE
      ) {
        return current.isMuted;
      }
      const nextMuted = webrtcManager.setMuted(!current.isMuted);
      set({ isMuted: nextMuted });
      return nextMuted;
    },

    toggleCamera: async () => {
      const current = get();
      if (
        current.mode !== "video" ||
        (current.status !== CALL_STATES.CONNECTING &&
          current.status !== CALL_STATES.ACTIVE)
      ) {
        return current.isCameraOn;
      }
      const targetCallId = current.callId;
      const res = await webrtcManager.setCameraEnabled?.(!current.isCameraOn);
      if (get().callId !== targetCallId || res?.aborted) {
        return get().isCameraOn;
      }
      if (res?.ok) {
        set({ isCameraOn: Boolean(res.cameraOn) });
        return Boolean(res.cameraOn);
      }
      if (res?.message) {
        notifyInfo(res.message);
      }
      return get().isCameraOn;
    },

    flipCamera: async () => {
      const current = get();
      if (
        current.mode !== "video" ||
        !current.hasMultipleCameras ||
        (current.status !== CALL_STATES.CONNECTING &&
          current.status !== CALL_STATES.ACTIVE)
      ) {
        return current.facingMode;
      }
      const res = await webrtcManager.flipCamera?.();
      if (res?.ok && res.facingMode) {
        set({ facingMode: res.facingMode });
        return res.facingMode;
      }
      if (res?.message) {
        notifyInfo(res.message);
      }
      return current.facingMode;
    },

    handleCallRinging: (payload) => {
      const current = get();
      if (
        current.status !== CALL_STATES.OUTGOING_RINGING ||
        current.role !== "caller" ||
        current.callId !== null
      ) {
        return;
      }
      if (!payload?.callId || typeof payload.callId !== "string") return;
      set({ callId: payload.callId });
    },

    handleCallIncoming: (payload) => {
      const current = get();
      if (!canTransition(current.status, CALL_STATES.INCOMING_RINGING)) {
        return;
      }
      if (
        !payload ||
        typeof payload.callId !== "string" ||
        !payload.callId ||
        (payload.mode !== "audio" && payload.mode !== "video") ||
        !payload.from?._id
      ) {
        return;
      }

      clearEndedResetTimer();
      clearDurationTimer();
      callActionSeq += 1;

      set({
        status: CALL_STATES.INCOMING_RINGING,
        callId: payload.callId,
        role: "callee",
        peer: sanitizePeer(payload.from),
        mode: payload.mode,
        isMuted: false,
        isCameraOn: payload.mode === "video",
        remoteCameraOn: payload.mode === "video",
        hasMultipleCameras: false,
        facingMode: "user",
        durationSeconds: 0,
        audioPlaybackBlocked: false,
        endedReason: null,
        error: null,
      });

      startRingtone();
    },

    handleCallUnavailable: (payload) => {
      const current = get();
      if (current.status !== CALL_STATES.OUTGOING_RINGING) {
        return;
      }
      const reason = payload?.reason || "offline";
      const message = UNAVAILABLE_MESSAGES[reason] || "User is unavailable.";
      notify(message);
      finishCall(reason, { error: message });
    },

    handleCallAccepted: async (payload) => {
      const current = get();
      if (
        current.status !== CALL_STATES.OUTGOING_RINGING ||
        current.role !== "caller" ||
        !current.callId ||
        payload?.callId !== current.callId
      ) {
        return;
      }

      const callId = current.callId;
      const callMode = current.mode === "video" ? "video" : "audio";
      const mySeq = ++callActionSeq;
      set({ status: CALL_STATES.CONNECTING, error: null });

      const result = await webrtcManager.startCallerSession(
        callId,
        makeWebRtcCallbacks(),
        { mode: callMode, startWithCamera: callMode === "video" }
      );
      if (mySeq !== callActionSeq || get().callId !== callId) {
        return;
      }

      if (result?.aborted) {
        return;
      }

      if (!result?.ok) {
        const socket = useAuthStore.getState().socket;
        if (socket?.connected) {
          socket.emit("call:end", { callId });
        }
        const msg = result?.message || "Unable to start voice call.";
        notify(msg);
        finishCall(result?.reason || "permission_denied", { error: msg });
      }
    },

    handleCallHandled: (payload) => {
      const current = get();
      if (!current.callId || payload?.callId !== current.callId) return;
      if (
        current.status !== CALL_STATES.INCOMING_RINGING &&
        current.status !== CALL_STATES.CONNECTING
      ) {
        return;
      }
      finishCall(null, { skipEndedState: true });
    },

    handleCallRejected: (payload) => {
      const current = get();
      if (
        current.status !== CALL_STATES.OUTGOING_RINGING ||
        !current.callId ||
        payload?.callId !== current.callId
      ) {
        return;
      }
      notifyInfo("Call declined.");
      finishCall("rejected");
    },

    handleCallCancelled: (payload) => {
      const current = get();
      if (
        current.role !== "callee" ||
        !current.callId ||
        payload?.callId !== current.callId ||
        (current.status !== CALL_STATES.INCOMING_RINGING &&
          current.status !== CALL_STATES.CONNECTING)
      ) {
        return;
      }
      finishCall("cancelled");
    },

    handleCallEnded: (payload) => {
      const current = get();
      if (
        !current.callId ||
        payload?.callId !== current.callId ||
        current.status === CALL_STATES.IDLE ||
        current.status === CALL_STATES.ENDED
      ) {
        return;
      }
      const reason = payload?.reason || "hangup";
      const message = ENDED_MESSAGES[reason] || "Call ended.";
      if (reason === "missed" || reason === "disconnected" || reason === "unfriended") {
        notify(message);
      } else {
        notifyInfo(message);
      }
      finishCall(reason);
    },

    handleCallError: (payload) => {
      const current = get();
      const message = payload?.message || "Call failed.";
      notify(message);

      if (current.status === CALL_STATES.OUTGOING_RINGING && !current.callId) {
        finishCall("failed", { error: message });
      }
    },

    handleCallSignal: async (payload) => {
      const current = get();
      if (
        !current.callId ||
        payload?.callId !== current.callId ||
        current.status === CALL_STATES.IDLE ||
        current.status === CALL_STATES.ENDED
      ) {
        return;
      }
      await webrtcManager.handleSignal(payload.callId, payload.data);
    },

    resetCallState: () => {
      callActionSeq += 1;
      stopRingtone();
      clearDurationTimer();
      clearEndedResetTimer();
      webrtcManager.cleanup();
      set({ ...INITIAL_CALL_STATE });
    },

    subscribeToCallEvents: () => {
      const socket = useAuthStore.getState().socket;
      if (!socket) return;

      if (activeSocket && activeSocket !== socket) {
        activeSocket.off("call:ringing");
        activeSocket.off("call:incoming");
        activeSocket.off("call:unavailable");
        activeSocket.off("call:accepted");
        activeSocket.off("call:handled");
        activeSocket.off("call:rejected");
        activeSocket.off("call:cancelled");
        activeSocket.off("call:ended");
        activeSocket.off("call:error");
        activeSocket.off("call:signal");
      }

      socket.off("call:ringing");
      socket.off("call:incoming");
      socket.off("call:unavailable");
      socket.off("call:accepted");
      socket.off("call:handled");
      socket.off("call:rejected");
      socket.off("call:cancelled");
      socket.off("call:ended");
      socket.off("call:error");
      socket.off("call:signal");

      activeSocket = socket;
      attachUnloadListeners();

      socket.on("call:ringing", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallRinging(payload);
      });
      socket.on("call:incoming", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallIncoming(payload);
      });
      socket.on("call:unavailable", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallUnavailable(payload);
      });
      socket.on("call:accepted", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallAccepted(payload);
      });
      socket.on("call:handled", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallHandled(payload);
      });
      socket.on("call:rejected", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallRejected(payload);
      });
      socket.on("call:cancelled", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallCancelled(payload);
      });
      socket.on("call:ended", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallEnded(payload);
      });
      socket.on("call:error", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallError(payload);
      });
      socket.on("call:signal", (payload) => {
        if (useAuthStore.getState().socket !== socket) return;
        get().handleCallSignal(payload);
      });
    },

    unsubscribeFromCallEvents: () => {
      detachUnloadListeners();
      const target = activeSocket || useAuthStore.getState().socket;
      if (target) {
        target.off("call:ringing");
        target.off("call:incoming");
        target.off("call:unavailable");
        target.off("call:accepted");
        target.off("call:handled");
        target.off("call:rejected");
        target.off("call:cancelled");
        target.off("call:ended");
        target.off("call:error");
        target.off("call:signal");
      }
      activeSocket = null;
    },
  };
});
