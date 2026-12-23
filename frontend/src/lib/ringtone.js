/**
 * Lightweight Web Audio API ringtone generator (no external audio assets).
 * Safely tolerates environments without AudioContext or blocked autoplay.
 */
export function createRingtonePlayer() {
  let audioCtx = null;
  let pulseTimer = null;
  let isPlaying = false;

  function playToneBurst() {
    if (!audioCtx || audioCtx.state === "closed") return;
    try {
      const now = audioCtx.currentTime;
      const oscA = audioCtx.createOscillator();
      const oscB = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      oscA.type = "sine";
      oscB.type = "sine";
      oscA.frequency.setValueAtTime(440, now);
      oscB.frequency.setValueAtTime(480, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.85);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);

      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(audioCtx.destination);

      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + 1.0);
      oscB.stop(now + 1.0);
    } catch {
      // Ignore Web Audio errors when autoplay is blocked
    }
  }

  function start() {
    if (isPlaying) return;
    const AudioContextCtor =
      typeof window !== "undefined"
        ? window.AudioContext || window.webkitAudioContext
        : null;
    if (typeof AudioContextCtor !== "function") return;

    try {
      audioCtx = new AudioContextCtor();
      if (typeof audioCtx.resume === "function" && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      isPlaying = true;
      playToneBurst();
      pulseTimer = setInterval(() => {
        if (!isPlaying) return;
        playToneBurst();
      }, 2400);
    } catch {
      stop();
    }
  }

  function stop() {
    isPlaying = false;
    if (pulseTimer) {
      clearInterval(pulseTimer);
      pulseTimer = null;
    }
    if (audioCtx) {
      try {
        if (typeof audioCtx.close === "function" && audioCtx.state !== "closed") {
          audioCtx.close().catch(() => {});
        }
      } catch {
        // Ignore close errors
      }
      audioCtx = null;
    }
  }

  async function resume() {
    if (!audioCtx || audioCtx.state === "closed") return false;
    if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
      try {
        await audioCtx.resume();
        return true;
      } catch {
        return false;
      }
    }
    return audioCtx.state === "running";
  }

  return { start, stop, resume };
}
