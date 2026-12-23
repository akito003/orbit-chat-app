import { axiosInstance } from "./axios.js";

function getMediaErrorMessage(error) {
  const name = error?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Microphone permission denied.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No microphone found on this device.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Microphone is already in use by another app.";
  }
  return "Unable to access microphone.";
}

function stopStreamTracks(stream) {
  if (!stream || typeof stream.getTracks !== "function") return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore track stop errors during cleanup
    }
  }
}

function serializeCandidate(candidate) {
  if (!candidate) return null;
  if (typeof candidate.toJSON === "function") {
    const json = candidate.toJSON();
    return json && typeof json === "object" ? json : null;
  }
  return {
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid ?? null,
    sdpMLineIndex: candidate.sdpMLineIndex ?? null,
    ...(candidate.usernameFragment ? { usernameFragment: candidate.usernameFragment } : {}),
  };
}

/**
 * Pure WebRTC 1:1 audio peer connection manager (no external WebRTC dependencies).
 * Handles ICE server fetch, microphone capture, offer/answer negotiation,
 * ICE candidate queueing before remote description, mute, audio playback, and cleanup.
 */
export function createWebRtcCallManager({
  fetchIceServers = async () => {
    const res = await axiosInstance.post("/calls/ice-servers");
    return Array.isArray(res?.data?.iceServers) ? res.data.iceServers : [];
  },
  getUserMediaFn = (constraints) => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      const err = new Error("Microphone API unavailable");
      err.name = "NotFoundError";
      return Promise.reject(err);
    }
    return navigator.mediaDevices.getUserMedia(constraints);
  },
  getPeerConnectionCtor = () =>
    typeof globalThis !== "undefined" ? globalThis.RTCPeerConnection : undefined,
  forceTurnRelay = () => import.meta.env?.VITE_FORCE_TURN_RELAY === "true",
} = {}) {
  let pc = null;
  let localStream = null;
  let remoteStream = null;
  let remoteAudioEl = null;
  let activeCallId = null;
  let sessionSeq = 0;
  let isMuted = false;
  let hasRemoteDescription = false;
  let pendingOffer = null;
  let pendingCandidates = [];
  let activeCallbacks = {};

  function resolvePeerConnectionCtor() {
    return typeof getPeerConnectionCtor === "function"
      ? getPeerConnectionCtor()
      : undefined;
  }

  function registerAudioElement(el) {
    remoteAudioEl = el || null;
    if (remoteAudioEl && remoteStream) {
      remoteAudioEl.srcObject = remoteStream;
      remoteAudioEl.play?.().catch?.(() => {});
    }
  }

  function detachAudioElement() {
    if (remoteAudioEl) {
      try {
        remoteAudioEl.srcObject = null;
      } catch {
        // Ignore DOM detach errors
      }
    }
  }

  function cleanup() {
    sessionSeq += 1;
    activeCallId = null;
    hasRemoteDescription = false;
    pendingOffer = null;
    pendingCandidates = [];
    isMuted = false;

    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch {
        // Ignore close errors
      }
      pc = null;
    }

    if (localStream) {
      stopStreamTracks(localStream);
      localStream = null;
    }

    remoteStream = null;
    detachAudioElement();
    activeCallbacks = {};
  }

  function setMuted(muted) {
    isMuted = Boolean(muted);
    if (localStream && typeof localStream.getAudioTracks === "function") {
      for (const track of localStream.getAudioTracks()) {
        track.enabled = !isMuted;
      }
    }
    return isMuted;
  }

  async function flushPendingCandidates(targetPc, callId) {
    while (pendingCandidates.length > 0 && pc === targetPc && activeCallId === callId) {
      const candidateInit = pendingCandidates.shift();
      try {
        await targetPc.addIceCandidate(candidateInit);
      } catch {
        // Ignore late or malformed candidate failures without dropping the call
      }
    }
  }

  async function applyOffer(targetPc, callId, offerData, callbacks) {
    await targetPc.setRemoteDescription({
      type: "offer",
      sdp: offerData.sdp,
    });
    if (pc !== targetPc || activeCallId !== callId) return;

    hasRemoteDescription = true;
    await flushPendingCandidates(targetPc, callId);
    if (pc !== targetPc || activeCallId !== callId) return;

    const answer = await targetPc.createAnswer();
    if (pc !== targetPc || activeCallId !== callId) return;

    await targetPc.setLocalDescription(answer);
    if (pc !== targetPc || activeCallId !== callId) return;

    callbacks.emitSignal?.(callId, {
      type: answer.type || "answer",
      sdp: answer.sdp,
    });
  }

  async function initPeerConnection(callId, role, callbacks) {
    cleanup();
    const mySeq = sessionSeq;
    activeCallId = callId;
    activeCallbacks = callbacks || {};

    let iceServers;
    try {
      iceServers = await fetchIceServers();
    } catch {
      iceServers = [];
    }
    if (mySeq !== sessionSeq) return { aborted: true };

    let stream;
    try {
      stream = await getUserMediaFn({ audio: true, video: false });
    } catch (err) {
      if (mySeq !== sessionSeq) return { aborted: true };
      const message = getMediaErrorMessage(err);
      cleanup();
      return { ok: false, reason: "permission_denied", message };
    }

    if (mySeq !== sessionSeq) {
      stopStreamTracks(stream);
      return { aborted: true };
    }

    localStream = stream;
    setMuted(isMuted);

    const PeerConn = resolvePeerConnectionCtor();
    if (typeof PeerConn !== "function") {
      cleanup();
      return { ok: false, reason: "failed", message: "WebRTC is not supported in this browser." };
    }

    const useRelayOnly =
      typeof forceTurnRelay === "function" ? Boolean(forceTurnRelay()) : Boolean(forceTurnRelay);
    const config = {
      iceServers: Array.isArray(iceServers) ? iceServers : [],
      ...(useRelayOnly ? { iceTransportPolicy: "relay" } : {}),
    };

    const peerConnection = new PeerConn(config);
    pc = peerConnection;

    if (typeof localStream.getTracks === "function") {
      for (const track of localStream.getTracks()) {
        peerConnection.addTrack(track, localStream);
      }
    }

    peerConnection.onicecandidate = (event) => {
      if (pc !== peerConnection || activeCallId !== callId) return;
      const serialized = serializeCandidate(event?.candidate);
      if (serialized) {
        activeCallbacks.emitSignal?.(callId, serialized);
      }
    };

    peerConnection.ontrack = (event) => {
      if (pc !== peerConnection || activeCallId !== callId) return;
      const streamObj = event?.streams?.[0] || null;
      if (streamObj) {
        remoteStream = streamObj;
        if (remoteAudioEl) {
          remoteAudioEl.srcObject = streamObj;
          remoteAudioEl.play?.().catch?.(() => {});
        }
      }
    };

    peerConnection.onconnectionstatechange = () => {
      if (pc !== peerConnection || activeCallId !== callId) return;
      const connState = peerConnection.connectionState;
      activeCallbacks.onConnectionStateChange?.(callId, connState);
      if (connState === "failed") {
        activeCallbacks.onConnectionFailed?.(callId, "Call connection failed.");
      }
    };

    try {
      if (role === "caller") {
        const offer = await peerConnection.createOffer();
        if (mySeq !== sessionSeq || pc !== peerConnection) return { aborted: true };
        await peerConnection.setLocalDescription(offer);
        if (mySeq !== sessionSeq || pc !== peerConnection) return { aborted: true };
        activeCallbacks.emitSignal?.(callId, {
          type: offer.type || "offer",
          sdp: offer.sdp,
        });
      } else if (role === "callee" && pendingOffer) {
        const queuedOffer = pendingOffer;
        pendingOffer = null;
        await applyOffer(peerConnection, callId, queuedOffer, activeCallbacks);
      }
    } catch {
      if (mySeq !== sessionSeq) return { aborted: true };
      cleanup();
      return { ok: false, reason: "failed", message: "Failed to negotiate voice call." };
    }

    return { ok: true };
  }

  async function handleSignal(callId, data) {
    if (!callId || callId !== activeCallId) return false;
    if (!data || typeof data !== "object" || Array.isArray(data)) return false;

    if (data.type === "offer") {
      if (!pc) {
        pendingOffer = data;
        return true;
      }
      await applyOffer(pc, callId, data, activeCallbacks);
      return true;
    }

    if (data.type === "answer") {
      if (!pc || hasRemoteDescription) return false;
      await pc.setRemoteDescription({
        type: "answer",
        sdp: data.sdp,
      });
      if (activeCallId !== callId) return false;
      hasRemoteDescription = true;
      await flushPendingCandidates(pc, callId);
      return true;
    }

    if ("candidate" in data) {
      const candidateInit = {
        candidate: data.candidate,
        sdpMid: data.sdpMid ?? null,
        sdpMLineIndex: data.sdpMLineIndex ?? null,
        ...(data.usernameFragment ? { usernameFragment: data.usernameFragment } : {}),
      };

      if (!pc || !hasRemoteDescription) {
        pendingCandidates.push(candidateInit);
        return true;
      }

      try {
        await pc.addIceCandidate(candidateInit);
      } catch {
        // Ignore invalid/late candidate errors
      }
      return true;
    }

    return false;
  }

  return {
    startCallerSession: (callId, callbacks) => initPeerConnection(callId, "caller", callbacks),
    startCalleeSession: (callId, callbacks) => initPeerConnection(callId, "callee", callbacks),
    handleSignal,
    setMuted,
    registerAudioElement,
    cleanup,
    _state: () => ({
      activeCallId,
      hasPc: Boolean(pc),
      hasLocalStream: Boolean(localStream),
      hasRemoteDescription,
      queuedCandidatesCount: pendingCandidates.length,
      isMuted,
    }),
  };
}

export const defaultWebRtcCallManager = createWebRtcCallManager();
