import { axiosInstance } from "./axios.js";

export const VIDEO_MAX_BITRATE_BPS = 500_000;
export const VIDEO_CONSTRAINTS = Object.freeze({
  width: { ideal: 640 },
  height: { ideal: 360 },
  frameRate: { ideal: 24, max: 30 },
  facingMode: "user",
});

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

function configureAudioElement(el) {
  if (!el) return;
  try {
    el.muted = false;
    el.volume = 1;
    el.autoplay = true;
    el.playsInline = true;
  } catch {
    // Ignore read-only properties in restricted/mock environments
  }
}

function describeTrack(track) {
  if (!track) return null;
  return {
    kind: track.kind || "unknown",
    enabled: Boolean(track.enabled),
    muted: Boolean(track.muted),
    readyState: track.readyState || "unknown",
  };
}

function extractStatsSummary(stats) {
  if (!stats) return null;
  const reports = new Map();

  if (typeof stats.forEach === "function") {
    stats.forEach((value, key) => {
      if (value && typeof value === "object") {
        reports.set(value.id || key, value);
      }
    });
  } else if (Array.isArray(stats)) {
    for (const report of stats) {
      if (report && report.id) {
        reports.set(report.id, report);
      }
    }
  } else {
    return null;
  }

  let selectedPair = null;
  for (const report of reports.values()) {
    if (report.type === "transport" && report.selectedCandidatePairId) {
      selectedPair = reports.get(report.selectedCandidatePairId) || null;
      if (selectedPair) break;
    }
  }
  if (!selectedPair) {
    for (const report of reports.values()) {
      if (report.type === "candidate-pair" && report.selected === true) {
        selectedPair = report;
        break;
      }
    }
  }
  if (!selectedPair) {
    for (const report of reports.values()) {
      if (
        report.type === "candidate-pair" &&
        report.nominated === true &&
        report.state === "succeeded"
      ) {
        selectedPair = report;
        break;
      }
    }
  }
  if (!selectedPair) {
    for (const report of reports.values()) {
      if (report.type === "candidate-pair" && report.state === "succeeded") {
        selectedPair = report;
        break;
      }
    }
  }

  const localCandidate = selectedPair?.localCandidateId
    ? reports.get(selectedPair.localCandidateId)
    : null;
  const remoteCandidate = selectedPair?.remoteCandidateId
    ? reports.get(selectedPair.remoteCandidateId)
    : null;

  let inboundBytes = 0;
  let inboundPackets = 0;
  let outboundBytes = 0;
  let outboundPackets = 0;
  let inboundVideoBytes = 0;
  let inboundVideoPackets = 0;
  let outboundVideoBytes = 0;
  let outboundVideoPackets = 0;

  for (const report of reports.values()) {
    const mediaKind = report.kind || report.mediaType;
    if (mediaKind === "audio") {
      if (report.type === "inbound-rtp") {
        inboundBytes += Number(report.bytesReceived || 0);
        inboundPackets += Number(report.packetsReceived || 0);
      } else if (report.type === "outbound-rtp") {
        outboundBytes += Number(report.bytesSent || 0);
        outboundPackets += Number(report.packetsSent || 0);
      }
    } else if (mediaKind === "video") {
      if (report.type === "inbound-rtp") {
        inboundVideoBytes += Number(report.bytesReceived || 0);
        inboundVideoPackets += Number(report.packetsReceived || 0);
      } else if (report.type === "outbound-rtp") {
        outboundVideoBytes += Number(report.bytesSent || 0);
        outboundVideoPackets += Number(report.packetsSent || 0);
      }
    }
  }

  return {
    candidatePair: selectedPair
      ? {
          localType: localCandidate?.candidateType || "unknown",
          remoteType: remoteCandidate?.candidateType || "unknown",
        }
      : null,
    inboundAudio: {
      bytesReceived: inboundBytes,
      packetsReceived: inboundPackets,
    },
    outboundAudio: {
      bytesSent: outboundBytes,
      packetsSent: outboundPackets,
    },
    inboundVideo: {
      bytesReceived: inboundVideoBytes,
      packetsReceived: inboundVideoPackets,
    },
    outboundVideo: {
      bytesSent: outboundVideoBytes,
      packetsSent: outboundVideoPackets,
    },
  };
}

/**
 * Pure WebRTC 1:1 audio & video peer connection manager (no external WebRTC dependencies).
 * Handles ICE server fetch, microphone/camera capture with audio-only fallback,
 * offer/answer negotiation, ICE candidate queueing, bitrate cap, camera toggle/flip,
 * media-state signaling, autoplay unlock handling, optional dev diagnostics, and cleanup.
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
  enumerateDevicesFn = () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.enumerateDevices !== "function"
    ) {
      return Promise.resolve([]);
    }
    return navigator.mediaDevices.enumerateDevices();
  },
  getPeerConnectionCtor = () =>
    typeof globalThis !== "undefined" ? globalThis.RTCPeerConnection : undefined,
  getMediaStreamCtor = () =>
    typeof globalThis !== "undefined" ? globalThis.MediaStream : undefined,
  forceTurnRelay = () => import.meta.env?.VITE_FORCE_TURN_RELAY === "true",
  debugEnabled = () => import.meta.env?.VITE_CALL_DEBUG === "true",
  debugLog = (...args) => {
    console.log("[PulseCall]", ...args);
  },
  statsIntervalMs = 2000,
  maxVideoBitrateBps = VIDEO_MAX_BITRATE_BPS,
  resumeAudioContext = null,
} = {}) {
  let pc = null;
  let videoTransceiver = null;
  let localStream = null;
  let remoteStream = null;
  let remoteAudioEl = null;
  let remoteVideoEl = null;
  let localVideoEl = null;
  let activeCallId = null;
  let currentMode = "audio";
  let sessionSeq = 0;
  let isMuted = false;
  let cameraOn = false;
  let facingMode = "user";
  let hasMultipleCameras = false;
  let hasRemoteDescription = false;
  let pendingOffer = null;
  let pendingCandidates = [];
  let activeCallbacks = {};
  let statsTimer = null;
  let trackDebugCleanups = [];
  let prevVideoOutboundSample = null;

  function isDebugEnabled() {
    try {
      return typeof debugEnabled === "function" ? Boolean(debugEnabled()) : Boolean(debugEnabled);
    } catch {
      return false;
    }
  }

  function logDebug(label, details) {
    if (!isDebugEnabled()) return;
    try {
      debugLog(label, details);
    } catch {
      // Never break call flow because of logging failures
    }
  }

  function clearStatsTimer() {
    if (statsTimer) {
      clearInterval(statsTimer);
      statsTimer = null;
    }
  }

  function clearTrackDebugListeners() {
    for (const detach of trackDebugCleanups) {
      try {
        detach();
      } catch {
        // Ignore cleanup errors
      }
    }
    trackDebugCleanups = [];
  }

  function attachTrackDebugListeners(track, side, callId) {
    if (!isDebugEnabled() || !track || typeof track.addEventListener !== "function") return;
    for (const eventName of ["mute", "unmute", "ended"]) {
      const handler = () => {
        if (activeCallId !== callId) return;
        logDebug(`Track event (${side}:${eventName})`, {
          callId,
          track: describeTrack(track),
        });
      };
      track.addEventListener(eventName, handler);
      if (typeof track.removeEventListener === "function") {
        trackDebugCleanups.push(() => track.removeEventListener(eventName, handler));
      }
    }
  }

  async function pollStatsOnce(targetPc, callId, mySeq) {
    if (!isDebugEnabled() || !targetPc || typeof targetPc.getStats !== "function") return;
    if (pc !== targetPc || activeCallId !== callId || mySeq !== sessionSeq) return;
    try {
      const stats = await targetPc.getStats();
      if (pc !== targetPc || activeCallId !== callId || mySeq !== sessionSeq) return;
      const summary = extractStatsSummary(stats);
      if (summary) {
        let extraVideo = {};
        if (currentMode === "video") {
          const nowMs = Date.now();
          let outboundVideoBitrateBps = null;
          if (prevVideoOutboundSample && nowMs > prevVideoOutboundSample.ts) {
            const deltaBytes =
              summary.outboundVideo.bytesSent - prevVideoOutboundSample.bytes;
            const deltaSec = (nowMs - prevVideoOutboundSample.ts) / 1000;
            if (deltaBytes >= 0 && deltaSec > 0) {
              outboundVideoBitrateBps = Math.round((deltaBytes * 8) / deltaSec);
            }
          }
          prevVideoOutboundSample = {
            ts: nowMs,
            bytes: summary.outboundVideo.bytesSent,
          };
          extraVideo = {
            videoBitrate: {
              configuredMaxBps: maxVideoBitrateBps,
              measuredOutboundBps: outboundVideoBitrateBps,
            },
          };
        }
        logDebug("Call stats", { callId, ...summary, ...extraVideo });
      }
    } catch {
      // Ignore stats polling failures
    }
  }

  function startStatsPolling(targetPc, callId, mySeq) {
    clearStatsTimer();
    if (!isDebugEnabled() || !targetPc || typeof targetPc.getStats !== "function") return;
    statsTimer = setInterval(() => {
      pollStatsOnce(targetPc, callId, mySeq);
    }, statsIntervalMs);
    if (typeof statsTimer.unref === "function") {
      statsTimer.unref();
    }
  }

  function resolvePeerConnectionCtor() {
    return typeof getPeerConnectionCtor === "function"
      ? getPeerConnectionCtor()
      : undefined;
  }

  function handlePlayRejected(err, callId, mySeq) {
    if (mySeq !== undefined && (mySeq !== sessionSeq || activeCallId !== callId)) {
      return;
    }
    const errName = err?.name || "Error";
    logDebug("Remote audio play() rejected", { callId, name: errName });
    if (errName === "NotAllowedError") {
      activeCallbacks.onAudioPlaybackStateChange?.(callId, {
        blocked: true,
        errorName: errName,
      });
    }
  }

  function attemptAudioPlay(el, callId, mySeq) {
    if (!el || typeof el.play !== "function") return;
    configureAudioElement(el);
    let playResult;
    try {
      playResult = el.play();
    } catch (err) {
      handlePlayRejected(err, callId, mySeq);
      return;
    }
    if (playResult && typeof playResult.then === "function") {
      playResult.then(
        () => {
          if (mySeq !== undefined && (mySeq !== sessionSeq || activeCallId !== callId)) {
            return;
          }
          logDebug("Remote audio playback started", { callId });
          activeCallbacks.onAudioPlaybackStateChange?.(callId, { blocked: false });
        },
        (err) => {
          handlePlayRejected(err, callId, mySeq);
        }
      );
    }
  }

  function registerAudioElement(el) {
    if (!el) {
      remoteAudioEl = null;
      return;
    }
    const isSameElement = el === remoteAudioEl;
    remoteAudioEl = el;
    configureAudioElement(remoteAudioEl);

    if (remoteStream) {
      const needsAssign = remoteAudioEl.srcObject !== remoteStream;
      if (needsAssign) {
        remoteAudioEl.srcObject = remoteStream;
      }
      if (!isSameElement || needsAssign) {
        attemptAudioPlay(remoteAudioEl, activeCallId, sessionSeq);
      }
    }
  }

  function configureVideoElement(el, { muted = true } = {}) {
    if (!el) return;
    try {
      el.muted = Boolean(muted);
      el.autoplay = true;
      el.playsInline = true;
    } catch {
      // Ignore read-only properties in mock elements
    }
  }

  function registerRemoteVideoElement(el) {
    if (!el) {
      remoteVideoEl = null;
      return;
    }
    const isSameElement = el === remoteVideoEl;
    remoteVideoEl = el;
    // Audio plays unmuted via remoteAudioEl so keeping remoteVideoEl muted avoids echo
    configureVideoElement(remoteVideoEl, { muted: true });

    if (remoteStream && currentMode === "video") {
      const needsAssign = remoteVideoEl.srcObject !== remoteStream;
      if (needsAssign) {
        remoteVideoEl.srcObject = remoteStream;
      }
      if (!isSameElement || needsAssign) {
        remoteVideoEl.play?.()?.catch?.(() => {});
      }
    }
  }

  function registerLocalVideoElement(el) {
    if (!el) {
      localVideoEl = null;
      return;
    }
    const isSameElement = el === localVideoEl;
    localVideoEl = el;
    configureVideoElement(localVideoEl, { muted: true });

    if (localStream && currentMode === "video") {
      const needsAssign = localVideoEl.srcObject !== localStream;
      if (needsAssign) {
        localVideoEl.srcObject = localStream;
      }
      if (!isSameElement || needsAssign) {
        localVideoEl.play?.()?.catch?.(() => {});
      }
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

  function detachVideoElements() {
    if (remoteVideoEl) {
      try {
        remoteVideoEl.srcObject = null;
      } catch {
        // Ignore DOM detach errors
      }
    }
    if (localVideoEl) {
      try {
        localVideoEl.srcObject = null;
      } catch {
        // Ignore DOM detach errors
      }
    }
  }

  function findVideoTransceiver(targetPc) {
    if (!targetPc || typeof targetPc.getTransceivers !== "function") return null;
    return (
      targetPc
        .getTransceivers()
        .find(
          (t) =>
            t?.sender?.track?.kind === "video" ||
            t?.receiver?.track?.kind === "video"
        ) || null
    );
  }

  function getVideoSender(targetPc) {
    if (videoTransceiver?.sender) return videoTransceiver.sender;
    const found = findVideoTransceiver(targetPc);
    if (found?.sender) {
      videoTransceiver = found;
      return found.sender;
    }
    if (targetPc && typeof targetPc.getSenders === "function") {
      return (
        targetPc.getSenders().find((s) => s?.track?.kind === "video") || null
      );
    }
    return null;
  }

  function ensureVideoTransceiver(targetPc) {
    if (!targetPc || currentMode !== "video") return null;
    const existing = videoTransceiver || findVideoTransceiver(targetPc);
    if (existing) {
      if (existing.direction !== "sendrecv") {
        existing.direction = "sendrecv";
      }
      videoTransceiver = existing;
      return existing;
    }
    if (typeof targetPc.addTransceiver === "function") {
      const created = targetPc.addTransceiver("video", { direction: "sendrecv" });
      videoTransceiver = created || null;
      return videoTransceiver;
    }
    return null;
  }

  async function applyVideoBitrateCap(targetPc) {
    if (!targetPc || currentMode !== "video") return false;
    try {
      const sender = getVideoSender(targetPc);
      if (!sender || typeof sender.setParameters !== "function") return false;
      const params =
        typeof sender.getParameters === "function"
          ? sender.getParameters() || {}
          : {};
      const nextEncodings =
        Array.isArray(params.encodings) && params.encodings.length > 0
          ? params.encodings.map((enc, idx) =>
              idx === 0 ? { ...enc, maxBitrate: maxVideoBitrateBps } : enc
            )
          : [{ maxBitrate: maxVideoBitrateBps }];
      await sender.setParameters({ ...params, encodings: nextEncodings });
      logDebug("Applied video bitrate cap", {
        callId: activeCallId,
        maxBitrateBps: maxVideoBitrateBps,
      });
      return true;
    } catch {
      return false;
    }
  }

  async function enableRemoteAudio() {
    try {
      if (typeof resumeAudioContext === "function") {
        await resumeAudioContext();
      }
    } catch {
      // Ignore Web Audio resume errors
    }

    if (!remoteAudioEl) {
      return { ok: false, reason: "no_audio_element" };
    }

    configureAudioElement(remoteAudioEl);
    if (remoteStream && remoteAudioEl.srcObject !== remoteStream) {
      remoteAudioEl.srcObject = remoteStream;
    }
    if (remoteVideoEl && remoteStream && currentMode === "video") {
      configureVideoElement(remoteVideoEl, { muted: true });
      if (remoteVideoEl.srcObject !== remoteStream) {
        remoteVideoEl.srcObject = remoteStream;
      }
      remoteVideoEl.play?.()?.catch?.(() => {});
    }

    if (typeof remoteAudioEl.play !== "function") {
      activeCallbacks.onAudioPlaybackStateChange?.(activeCallId, { blocked: false });
      return { ok: true };
    }

    try {
      await remoteAudioEl.play();
      logDebug("Remote audio unlocked by user gesture", { callId: activeCallId });
      activeCallbacks.onAudioPlaybackStateChange?.(activeCallId, { blocked: false });
      return { ok: true };
    } catch (err) {
      const errName = err?.name || "Error";
      logDebug("enableRemoteAudio() play() failed", { callId: activeCallId, name: errName });
      if (errName === "NotAllowedError") {
        activeCallbacks.onAudioPlaybackStateChange?.(activeCallId, {
          blocked: true,
          errorName: errName,
        });
      }
      return { ok: false, errorName: errName };
    }
  }

  function cleanup() {
    sessionSeq += 1;
    activeCallId = null;
    currentMode = "audio";
    hasRemoteDescription = false;
    pendingOffer = null;
    pendingCandidates = [];
    isMuted = false;
    cameraOn = false;
    facingMode = "user";
    hasMultipleCameras = false;
    prevVideoOutboundSample = null;

    clearStatsTimer();
    clearTrackDebugListeners();

    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.oniceconnectionstatechange = null;
        pc.onsignalingstatechange = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch {
        // Ignore close errors
      }
      pc = null;
    }
    videoTransceiver = null;

    if (localStream) {
      stopStreamTracks(localStream);
      localStream = null;
    }

    remoteStream = null;
    detachAudioElement();
    detachVideoElements();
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

  function emitCurrentMediaState(callId) {
    if (currentMode !== "video" || !callId || activeCallId !== callId) return;
    activeCallbacks.emitSignal?.(callId, {
      kind: "media-state",
      cameraOn: Boolean(cameraOn),
    });
  }

  async function setCameraEnabled(enabled) {
    const nextOn = Boolean(enabled);
    if (currentMode !== "video" || !pc || !localStream) {
      return { ok: false, cameraOn: false };
    }

    const callId = activeCallId;
    const mySeq = sessionSeq;
    const targetPc = pc;
    const sender = getVideoSender(targetPc);
    const videoTracks =
      typeof localStream.getVideoTracks === "function"
        ? localStream.getVideoTracks()
        : [];

    // Turning camera OFF: replace track with null and stop local track to release camera light
    if (!nextOn) {
      if (sender && typeof sender.replaceTrack === "function") {
        try {
          await sender.replaceTrack(null);
        } catch {
          // Fall through to disabling tracks cleanly
        }
        if (mySeq !== sessionSeq || pc !== targetPc || activeCallId !== callId) {
          return { ok: false, cameraOn: false, aborted: true };
        }
        for (const track of videoTracks) {
          try {
            if (typeof localStream.removeTrack === "function") {
              localStream.removeTrack(track);
            }
            track.stop?.();
          } catch {
            // Ignore track stop failures
          }
        }
      } else {
        for (const track of videoTracks) {
          track.enabled = false;
        }
      }
      cameraOn = false;
      emitCurrentMediaState(callId);
      return { ok: true, cameraOn: false };
    }

    // Turning camera ON: reuse live track if present, otherwise capture a new one
    // and attach it via sender.replaceTrack (never addTrack, no renegotiation).
    const liveTrack = videoTracks.find((t) => t && t.readyState !== "ended");
    if (liveTrack) {
      liveTrack.enabled = true;
      if (sender && typeof sender.replaceTrack === "function" && sender.track !== liveTrack) {
        try {
          await sender.replaceTrack(liveTrack);
        } catch {
          return { ok: false, cameraOn: false, message: "Camera is unavailable." };
        }
        if (mySeq !== sessionSeq || pc !== targetPc || activeCallId !== callId) {
          return { ok: false, cameraOn: false, aborted: true };
        }
      }
      await applyVideoBitrateCap(targetPc);
      cameraOn = true;
      emitCurrentMediaState(callId);
      return { ok: true, cameraOn: true };
    }

    if (!sender || typeof sender.replaceTrack !== "function") {
      cameraOn = false;
      emitCurrentMediaState(callId);
      return { ok: false, cameraOn: false, message: "Camera is unavailable." };
    }

    let camStream;
    try {
      camStream = await getUserMediaFn({
        audio: false,
        video: { ...VIDEO_CONSTRAINTS, facingMode },
      });
    } catch {
      if (mySeq !== sessionSeq || pc !== targetPc || activeCallId !== callId) {
        return { ok: false, cameraOn: false, aborted: true };
      }
      cameraOn = false;
      emitCurrentMediaState(callId);
      return { ok: false, cameraOn: false, message: "Camera is unavailable." };
    }

    if (mySeq !== sessionSeq || pc !== targetPc || activeCallId !== callId) {
      stopStreamTracks(camStream);
      return { ok: false, cameraOn: false, aborted: true };
    }

    const newTrack = camStream?.getVideoTracks?.()?.[0];
    if (!newTrack) {
      stopStreamTracks(camStream);
      cameraOn = false;
      emitCurrentMediaState(callId);
      return { ok: false, cameraOn: false, message: "Camera is unavailable." };
    }

    newTrack.enabled = true;
    try {
      await sender.replaceTrack(newTrack);
    } catch {
      stopStreamTracks(camStream);
      cameraOn = false;
      emitCurrentMediaState(callId);
      return { ok: false, cameraOn: false, message: "Camera is unavailable." };
    }

    if (mySeq !== sessionSeq || pc !== targetPc || activeCallId !== callId) {
      stopStreamTracks(camStream);
      return { ok: false, cameraOn: false, aborted: true };
    }

    for (const oldTrack of videoTracks) {
      try {
        if (typeof localStream.removeTrack === "function") {
          localStream.removeTrack(oldTrack);
        }
        oldTrack.stop?.();
      } catch {
        // Ignore old track stop failures
      }
    }
    if (typeof localStream.addTrack === "function") {
      localStream.addTrack(newTrack);
    }

    await applyVideoBitrateCap(targetPc);
    cameraOn = true;
    if (localVideoEl) {
      configureVideoElement(localVideoEl, { muted: true });
      localVideoEl.srcObject = localStream;
      localVideoEl.play?.()?.catch?.(() => {});
    }
    emitCurrentMediaState(callId);
    return { ok: true, cameraOn: true };
  }

  async function flipCamera() {
    if (currentMode !== "video" || !pc || !localStream) {
      return { ok: false, facingMode };
    }
    const nextFacing = facingMode === "user" ? "environment" : "user";
    let newCamStream;
    try {
      newCamStream = await getUserMediaFn({
        audio: false,
        video: { ...VIDEO_CONSTRAINTS, facingMode: nextFacing },
      });
    } catch {
      return { ok: false, facingMode, message: "Unable to switch camera." };
    }

    const newVideoTrack = newCamStream?.getVideoTracks?.()?.[0];
    if (!newVideoTrack) {
      stopStreamTracks(newCamStream);
      return { ok: false, facingMode, message: "Unable to switch camera." };
    }

    newVideoTrack.enabled = cameraOn;
    const oldVideoTracks =
      typeof localStream.getVideoTracks === "function"
        ? localStream.getVideoTracks()
        : [];
    const sender = getVideoSender(pc);

    if (sender && typeof sender.replaceTrack === "function") {
      await sender.replaceTrack(newVideoTrack);
    }

    for (const oldTrack of oldVideoTracks) {
      try {
        if (typeof localStream.removeTrack === "function") {
          localStream.removeTrack(oldTrack);
        }
        oldTrack.stop?.();
      } catch {
        // Ignore old track stop failures
      }
    }
    if (typeof localStream.addTrack === "function") {
      localStream.addTrack(newVideoTrack);
    }

    facingMode = nextFacing;
    await applyVideoBitrateCap(pc);
    if (localVideoEl) {
      configureVideoElement(localVideoEl, { muted: true });
      localVideoEl.srcObject = localStream;
      localVideoEl.play?.()?.catch?.(() => {});
    }
    return { ok: true, facingMode };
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

    // For video calls, ensure the negotiated SDP has a sendrecv video transceiver
    // even when answering without a local camera track, avoiding later renegotiation.
    if (currentMode === "video") {
      ensureVideoTransceiver(targetPc);
      await applyVideoBitrateCap(targetPc);
      if (pc !== targetPc || activeCallId !== callId) return;
    }

    const answer = await targetPc.createAnswer();
    if (pc !== targetPc || activeCallId !== callId) return;

    await targetPc.setLocalDescription(answer);
    if (pc !== targetPc || activeCallId !== callId) return;

    callbacks.emitSignal?.(callId, {
      type: answer.type || "answer",
      sdp: answer.sdp,
    });
  }

  async function initPeerConnection(
    callId,
    role,
    callbacks,
    { mode = "audio", startWithCamera = true } = {}
  ) {
    cleanup();
    const mySeq = sessionSeq;
    activeCallId = callId;
    currentMode = mode === "video" ? "video" : "audio";
    activeCallbacks = callbacks || {};

    let iceServers;
    try {
      iceServers = await fetchIceServers();
    } catch {
      iceServers = [];
    }
    if (mySeq !== sessionSeq) return { aborted: true };

    let stream;
    let cameraFallback = false;
    if (currentMode === "video" && startWithCamera) {
      try {
        stream = await getUserMediaFn({
          audio: true,
          video: { ...VIDEO_CONSTRAINTS },
        });
      } catch {
        if (mySeq !== sessionSeq) return { aborted: true };
        // Retry audio-only if camera access fails; if mic fails, end call as in voice flow
        try {
          stream = await getUserMediaFn({ audio: true, video: false });
          cameraFallback = true;
        } catch (audioErr) {
          if (mySeq !== sessionSeq) return { aborted: true };
          const message = getMediaErrorMessage(audioErr);
          cleanup();
          return { ok: false, reason: "permission_denied", message };
        }
      }
    } else {
      try {
        stream = await getUserMediaFn({ audio: true, video: false });
      } catch (err) {
        if (mySeq !== sessionSeq) return { aborted: true };
        const message = getMediaErrorMessage(err);
        cleanup();
        return { ok: false, reason: "permission_denied", message };
      }
    }

    if (mySeq !== sessionSeq) {
      stopStreamTracks(stream);
      return { aborted: true };
    }

    localStream = stream;
    const localVideoTracks =
      typeof localStream.getVideoTracks === "function"
        ? localStream.getVideoTracks()
        : [];
    cameraOn =
      currentMode === "video" && !cameraFallback && startWithCamera && localVideoTracks.length > 0;
    for (const vTrack of localVideoTracks) {
      vTrack.enabled = cameraOn;
    }
    setMuted(isMuted);

    if (currentMode === "video" && localVideoEl) {
      configureVideoElement(localVideoEl, { muted: true });
      localVideoEl.srcObject = localStream;
      localVideoEl.play?.()?.catch?.(() => {});
    }

    if (currentMode === "video") {
      try {
        const devices = await enumerateDevicesFn();
        if (mySeq === sessionSeq) {
          const videoInputs = Array.isArray(devices)
            ? devices.filter((d) => d?.kind === "videoinput")
            : [];
          hasMultipleCameras = videoInputs.length > 1;
        }
      } catch {
        hasMultipleCameras = false;
      }
      if (mySeq !== sessionSeq) {
        stopStreamTracks(stream);
        return { aborted: true };
      }
      activeCallbacks.onMediaCapabilities?.(callId, {
        hasMultipleCameras,
        cameraOn,
        facingMode,
      });
      if (cameraFallback) {
        activeCallbacks.onCameraFallback?.(
          callId,
          "Camera is unavailable — continuing with voice only."
        );
      }
    }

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

    logDebug("Initialized peer connection", {
      callId,
      role,
      mode: currentMode,
      iceTransportPolicy: useRelayOnly ? "relay" : "all",
      iceServerCount: config.iceServers.length,
    });

    if (typeof localStream.getTracks === "function") {
      for (const track of localStream.getTracks()) {
        if (track.kind === "audio") {
          track.enabled = !isMuted;
        } else if (track.kind === "video") {
          track.enabled = cameraOn;
        }
        peerConnection.addTrack(track, localStream);
        logDebug("Local track added", {
          callId,
          role,
          track: describeTrack(track),
        });
        attachTrackDebugListeners(track, "local", callId);
      }
    }

    if (currentMode === "video") {
      if (role === "caller") {
        ensureVideoTransceiver(peerConnection);
      }
      await applyVideoBitrateCap(peerConnection);
    }

    peerConnection.onicecandidate = (event) => {
      if (pc !== peerConnection || activeCallId !== callId) return;
      const serialized = serializeCandidate(event?.candidate);
      if (serialized) {
        activeCallbacks.emitSignal?.(callId, serialized);
      }
    };

    peerConnection.oniceconnectionstatechange = () => {
      if (pc !== peerConnection || activeCallId !== callId) return;
      const iceState = peerConnection.iceConnectionState;
      logDebug("ICE connection state change", { callId, iceConnectionState: iceState });
      if (iceState === "connected" || iceState === "completed") {
        pollStatsOnce(peerConnection, callId, mySeq);
      }
    };

    peerConnection.onsignalingstatechange = () => {
      if (pc !== peerConnection || activeCallId !== callId) return;
      logDebug("Signaling state change", {
        callId,
        signalingState: peerConnection.signalingState,
      });
    };

    peerConnection.ontrack = (event) => {
      if (pc !== peerConnection || activeCallId !== callId) return;
      const track = event?.track || null;
      let streamObj = event?.streams?.[0] || null;
      let usedFallbackStream = false;

      if (!streamObj && track) {
        if (remoteStream && typeof remoteStream.addTrack === "function") {
          if (
            typeof remoteStream.getTracks !== "function" ||
            !remoteStream.getTracks().includes(track)
          ) {
            remoteStream.addTrack(track);
          }
          streamObj = remoteStream;
        } else {
          const MediaStreamCtor =
            typeof getMediaStreamCtor === "function"
              ? getMediaStreamCtor()
              : typeof globalThis !== "undefined"
              ? globalThis.MediaStream
              : undefined;
          if (typeof MediaStreamCtor === "function") {
            streamObj = new MediaStreamCtor([track]);
            usedFallbackStream = true;
          }
        }
      }

      logDebug("Remote track event", {
        callId,
        track: describeTrack(track),
        streamCount: Array.isArray(event?.streams) ? event.streams.length : 0,
        usedFallbackStream,
      });
      attachTrackDebugListeners(track, "remote", callId);

      if (!streamObj) return;
      remoteStream = streamObj;
      if (remoteAudioEl) {
        configureAudioElement(remoteAudioEl);
        if (remoteAudioEl.srcObject !== streamObj) {
          remoteAudioEl.srcObject = streamObj;
        }
        attemptAudioPlay(remoteAudioEl, callId, mySeq);
      }
      if (remoteVideoEl && currentMode === "video") {
        configureVideoElement(remoteVideoEl, { muted: true });
        if (remoteVideoEl.srcObject !== streamObj) {
          remoteVideoEl.srcObject = streamObj;
        }
        remoteVideoEl.play?.()?.catch?.(() => {});
      }
    };

    peerConnection.onconnectionstatechange = () => {
      if (pc !== peerConnection || activeCallId !== callId) return;
      const connState = peerConnection.connectionState;
      logDebug("Connection state change", { callId, connectionState: connState });
      activeCallbacks.onConnectionStateChange?.(callId, connState);
      if (connState === "connected") {
        if (currentMode === "video") {
          applyVideoBitrateCap(peerConnection);
          emitCurrentMediaState(callId);
        }
        pollStatsOnce(peerConnection, callId, mySeq);
      }
      if (connState === "failed") {
        activeCallbacks.onConnectionFailed?.(callId, "Call connection failed.");
      }
    };

    startStatsPolling(peerConnection, callId, mySeq);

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

    if (data.kind === "media-state") {
      if (typeof data.cameraOn === "boolean") {
        activeCallbacks.onRemoteMediaState?.(callId, { cameraOn: data.cameraOn });
      }
      return true;
    }

    if ("kind" in data) {
      // Safely ignore unknown signal data kinds
      return false;
    }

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
    startCallerSession: (callId, callbacks, opts) =>
      initPeerConnection(callId, "caller", callbacks, opts),
    startCalleeSession: (callId, callbacks, opts) =>
      initPeerConnection(callId, "callee", callbacks, opts),
    handleSignal,
    setMuted,
    setCameraEnabled,
    flipCamera,
    registerAudioElement,
    registerRemoteVideoElement,
    registerLocalVideoElement,
    enableRemoteAudio,
    cleanup,
    _state: () => ({
      activeCallId,
      mode: currentMode,
      hasPc: Boolean(pc),
      hasLocalStream: Boolean(localStream),
      hasRemoteStream: Boolean(remoteStream),
      hasRemoteAudioEl: Boolean(remoteAudioEl),
      hasRemoteVideoEl: Boolean(remoteVideoEl),
      hasLocalVideoEl: Boolean(localVideoEl),
      hasRemoteDescription,
      queuedCandidatesCount: pendingCandidates.length,
      isMuted,
      cameraOn,
      facingMode,
      hasMultipleCameras,
    }),
  };
}

export const defaultWebRtcCallManager = createWebRtcCallManager();
