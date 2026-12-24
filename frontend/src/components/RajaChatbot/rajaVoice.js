/**
 * @file frontend/src/components/RajaChatbot/rajaVoice.js
 * @description Wake-word ("Hey Raja") speech recognition with Web Audio noise reduction and DOM blink helpers.
 */

export function normalizeIndianEnglish(text) {
  let s = String(text || "").trim();
  if (!s) return "";
  s = s
    .replace(/\b(?:eh|ae|ei|ey|a)\s+(raja|raza|rajaa|rajaah|rajah|roger|rajar|razar)\b/gi, "hey raja")
    .replace(/\b(?:clickon|klickon|clicon)\b/gi, "click on")
    .replace(/\b(?:klick|clic|cleek|clik)\b/gi, "click")
    .replace(/\b(?:opan|upen|opn)\b/gi, "open")
    .replace(/\b(?:selact|silect|salect)\b/gi, "select")
    .replace(/\b(?:filtar|filder|fitter)\b/gi, "filter")
    .replace(/\baddfilter\b/gi, "add filter")
    .replace(/\b(?:riport|reportz)\b/gi, "reports")
    // Common Indian-English STT for "write <label> to <text>" -> "right <label> to <text>"
    .replace(/^(?:right|rite)\s+(.+\s+to\s+.+)$/i, "write $1")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

function pickBestAlternative(result) {
  if (!result || !result.length) return "";
  const hintRe = /\b(raja|raza|rajah|roger|open|click|select|write|change|filter|report|diet|inventory|expense|dashboard)\b/i;
  for (let j = 0; j < result.length; j++) {
    const t = String(result[j]?.transcript || "").trim();
    if (t && hintRe.test(t)) return t;
  }
  return String(result[0]?.transcript || "").trim();
}

const WAKE_WORD_REGEX =
  /\b(?:hey|hay|hi|hello|ok|okay|a)\s+(?:raja|raza|rajaa|rajaah|rajah|roger|rajar|razar)\b[\s,.:;-]*(.*)$/i;

export function parseWakeWord(transcript) {
  const raw = normalizeIndianEnglish(transcript);
  if (!raw) return { woke: false, command: "" };
  const m = raw.match(WAKE_WORD_REGEX);
  if (!m) return { woke: false, command: "" };
  return {
    woke: true,
    command: String(m[1] || "").trim(),
  };
}

export function isVoiceSupported() {
  if (typeof window === "undefined") return false;
  if (window.DailyExpensesSpeech && typeof window.DailyExpensesSpeech.isAvailable === "function") {
    try {
      return Boolean(window.DailyExpensesSpeech.isAvailable());
    } catch {
      return false;
    }
  }
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function blinkElement(el, kind = "input") {
  if (!el || typeof el.classList === "undefined") {
    return Promise.resolve();
  }
  const className = kind === "button" ? "raja-blink-button" : "raja-blink-input";
  try {
    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  } catch {
    // ignore
  }
  // Restart animation cleanly if already present
  el.classList.remove(className);
  // eslint-disable-next-line no-unused-expressions
  el.offsetWidth;
  el.classList.add(className);

  const waitBeforeActionMs = kind === "button" ? 650 : 0;
  const clearAfterMs = kind === "button" ? 1100 : 1900;

  window.setTimeout(() => {
    try {
      el.classList.remove(className);
    } catch {
      // ignore
    }
  }, clearAfterMs);

  if (waitBeforeActionMs > 0) {
    return new Promise((resolve) => window.setTimeout(resolve, waitBeforeActionMs));
  }
  return Promise.resolve();
}

/**
 * Opens a noise-suppressed audio stream (echo cancellation, noise suppression, auto gain control)
 * and attaches a speech-band biquad filter (120Hz high-pass -> 3800Hz low-pass) to reduce background
 * fan/rumble/hiss and monitor ambient RMS energy as a speech gate.
 */
async function createNoiseReductionPipeline() {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    return null;
  }

  let stream = null;
  let audioCtx = null;
  let isSpeechActive = () => true;
  let getLevel = () => 0;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
      video: false,
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);

      const highPass = audioCtx.createBiquadFilter();
      highPass.type = "highpass";
      highPass.frequency.value = 120;
      highPass.Q.value = 0.707;

      const lowPass = audioCtx.createBiquadFilter();
      lowPass.type = "lowpass";
      lowPass.frequency.value = 3800;
      lowPass.Q.value = 0.707;

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.8;

      source.connect(highPass);
      highPass.connect(lowPass);
      lowPass.connect(analyser);

      // Resume suspended AudioContext so analyser does not read permanent silence (all 128s)
      if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
        void audioCtx.resume().catch(() => {});
      }

      const buffer = new Uint8Array(analyser.frequencyBinCount);
      let noiseFloor = 0.008;
      let lastSpeechAt = Date.now();
      let hasLiveSignal = false;

      isSpeechActive = () => {
        try {
          // Never drop transcripts if AudioContext is suspended or blocked
          if (!audioCtx || audioCtx.state !== "running") return true;
          analyser.getByteTimeDomainData(buffer);
          let sumSq = 0;
          for (let i = 0; i < buffer.length; i++) {
            const norm = (buffer[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / buffer.length);
          // If analyser returns flat digital silence, fail open so speech is never dropped
          if (rms > 0.0005) hasLiveSignal = true;
          if (!hasLiveSignal) return true;

          // Adapt ambient noise floor slowly when quiet
          if (rms < noiseFloor * 1.4) {
            noiseFloor = noiseFloor * 0.92 + rms * 0.08;
          }
          const threshold = Math.max(0.01, noiseFloor * 1.5);
          if (rms >= threshold) {
            lastSpeechAt = Date.now();
            return true;
          }
          // Allow brief grace window after speech drops
          return Date.now() - lastSpeechAt < 2500;
        } catch {
          return true;
        }
      };

      getLevel = () => {
        try {
          if (!audioCtx || audioCtx.state !== "running") return 0;
          analyser.getByteTimeDomainData(buffer);
          let sumSq = 0;
          for (let i = 0; i < buffer.length; i++) {
            const norm = (buffer[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / buffer.length);
          if (rms <= 0.001) return 0;
          const above = Math.max(0, rms - noiseFloor);
          return Math.min(1, above / 0.085);
        } catch {
          return 0;
        }
      };
    }
  } catch {
    // Mic pipeline unavailable — SpeechRecognition can still run on platforms that manage its own mic
    return null;
  }

  return {
    isSpeechActive,
    getLevel,
    destroy: () => {
      try {
        if (audioCtx) void audioCtx.close();
      } catch {
        // ignore
      }
      try {
        if (stream) stream.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore
      }
    },
  };
}

export function startRajaVoiceListener({
  onFinalTranscript,
  onInterimTranscript,
  onLevel,
  onStatus,
  onError,
  lang = "en-IN",
}) {
  let stopped = false;
  let isListening = false;
  let permissionDenied = false;
  let lastActivityAt = Date.now();
  let restartTimer = null;
  let restartAt = 0;
  let watchdogTimer = null;
  let recognition = null;
  let nrPipeline = null;

  const touchActivity = () => {
    lastActivityAt = Date.now();
  };

  const scheduleRestart = (delayMs = 500) => {
    if (stopped || permissionDenied) return;
    const targetAt = Date.now() + delayMs;
    // Keep an existing longer backoff (e.g. "busy" or "network") instead of shrinking it
    if (restartTimer && targetAt < restartAt) return;
    window.clearTimeout(restartTimer);
    restartAt = targetAt;
    restartTimer = window.setTimeout(() => {
      restartTimer = null;
      restartAt = 0;
      if (!stopped && !permissionDenied) startOnce();
    }, delayMs);
  };

  // Watchdog: recovers silently stalled SpeechRecognizer or dropped Bluetooth HFP sessions
  const startWatchdog = () => {
    if (watchdogTimer) return;
    watchdogTimer = window.setInterval(() => {
      if (stopped || permissionDenied) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (restartTimer) return;
      const idleMs = Date.now() - lastActivityAt;
      if (idleMs > 18000) {
        isListening = false;
        touchActivity();
        onStatus?.("retrying");
        scheduleRestart(200);
      }
    }, 5000);
  };

  const onVisibilityChange = () => {
    if (stopped || permissionDenied) return;
    if (typeof document !== "undefined" && !document.hidden) {
      if (!isListening && !restartTimer) {
        touchActivity();
        scheduleRestart(250);
      }
    }
  };
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  const stopWatchdog = () => {
    if (watchdogTimer) {
      window.clearInterval(watchdogTimer);
      watchdogTimer = null;
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  };

  // Path 1: Native Android Speech Bridge
  const nativeSpeech =
    typeof window !== "undefined" &&
    window.DailyExpensesSpeech &&
    typeof window.DailyExpensesSpeech.startListening === "function"
      ? window.DailyExpensesSpeech
      : null;

  if (nativeSpeech) {
    const prevHandler = window.__onNativeVoiceEvent;
    window.__onNativeVoiceEvent = (ev) => {
      if (stopped) return;
      touchActivity();
      const type = String(ev?.type || "");
      const value = String(ev?.value || "").trim();
      if (type === "start") {
        isListening = true;
        onStatus?.("listening");
      } else if (type === "level") {
        const lvl = Number.parseFloat(value);
        if (Number.isFinite(lvl)) onLevel?.(Math.max(0, Math.min(1, lvl)));
      } else if (type === "interim" && value) {
        onInterimTranscript?.(value);
      } else if (type === "processing") {
        // Android recognizer finished capturing speech and is computing final results.
        // Do not restart here; wait for "final"/"end".
      } else if (type === "final" && value) {
        onFinalTranscript?.(value);
      } else if (type === "error") {
        isListening = false;
        if (value === "not-allowed") {
          permissionDenied = true;
          onError?.("Microphone permission denied.");
          onStatus?.("error");
          stopped = true;
          return;
        }
        if (value === "busy") {
          scheduleRestart(1200);
          return;
        }
        if (value !== "no-speech") {
          onStatus?.("retrying");
        }
        scheduleRestart(value === "network" ? 1800 : 500);
      } else if (type === "end") {
        isListening = false;
        // Give Android's audio service a clean beat to release the mic before restarting
        scheduleRestart(600);
      }
    };

    const startOnce = () => {
      if (stopped) return;
      try {
        nativeSpeech.startListening(lang);
      } catch {
        scheduleRestart(1200);
      }
    };

    touchActivity();
    startOnce();
    startWatchdog();

    const stopNative = () => {
      stopped = true;
      isListening = false;
      stopWatchdog();
      window.clearTimeout(restartTimer);
      try {
        nativeSpeech.stopListening();
      } catch {
        // ignore
      }
      onLevel?.(0);
      if (window.__onNativeVoiceEvent !== prevHandler) {
        window.__onNativeVoiceEvent = prevHandler || null;
      }
    };
    stopNative.ensureListening = () => {
      if (stopped || permissionDenied || isListening) return;
      scheduleRestart(220);
    };
    return stopNative;
  }

  // Path 2: Web Speech API + Web Audio noise reduction
  const SR =
    typeof window !== "undefined"
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  if (!SR) {
    onError?.("Speech recognition is not supported in this browser.");
    return () => {};
  }

  const startOnce = () => {
    if (stopped) return;
    try {
      recognition = new SR();
      recognition.lang = lang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 3;

      recognition.onstart = () => {
        isListening = true;
        touchActivity();
        if (!stopped) onStatus?.("listening");
      };

      recognition.onresult = (event) => {
        if (stopped) return;
        touchActivity();
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (!result) continue;
          const text = normalizeIndianEnglish(pickBestAlternative(result));
          if (!text) continue;
          if (!result.isFinal) {
            interim = interim ? `${interim} ${text}` : text;
            continue;
          }
          // Noise gate: skip low-energy ambient false triggers when Web Audio pipeline is active
          if (nrPipeline && !nrPipeline.isSpeechActive()) continue;
          onInterimTranscript?.("");
          onFinalTranscript?.(text);
        }
        if (interim) {
          onInterimTranscript?.(interim);
          if (!nrPipeline) {
            // Fallback pulse for mobile browsers without concurrent Web Audio access
            onLevel?.(0.55 + Math.min(0.4, interim.length * 0.015));
          }
        }
      };

      recognition.onspeechstart = () => {
        if (!stopped && !nrPipeline) onLevel?.(0.5);
      };
      recognition.onspeechend = () => {
        if (!stopped && !nrPipeline) onLevel?.(0);
      };

      recognition.onerror = (event) => {
        const errCode = String(event?.error || "");
        if (errCode === "not-allowed" || errCode === "service-not-allowed") {
          isListening = false;
          permissionDenied = true;
          onError?.("Microphone permission denied.");
          onStatus?.("error");
          stopped = true;
          return;
        }
        if (errCode !== "no-speech") {
          isListening = false;
        }
        if (errCode === "network") {
          onStatus?.("retrying");
          scheduleRestart(1800);
          return;
        }
        if (errCode === "audio-capture") {
          onStatus?.("retrying");
          scheduleRestart(1200);
          return;
        }
        if (errCode !== "no-speech" && errCode !== "aborted") {
          onStatus?.("retrying");
        }
      };

      recognition.onend = () => {
        isListening = false;
        if (!stopped) scheduleRestart(400);
      };

      recognition.start();
    } catch {
      scheduleRestart(1200);
    }
  };

  // Start SpeechRecognition immediately so getUserMedia never delays or blocks mic access on mobile.
  // Attach the Web Audio noise-gate only when it succeeds without competing for the mic.
  touchActivity();
  startOnce();
  startWatchdog();
  let levelTimer = null;
  void (async () => {
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
    if (isMobile) return; // Mobile browsers enforce exclusive mic access; browser handles built-in NS
    nrPipeline = await createNoiseReductionPipeline();
    if (!stopped && nrPipeline && typeof nrPipeline.getLevel === "function") {
      levelTimer = window.setInterval(() => {
        if (stopped || !nrPipeline) return;
        onLevel?.(nrPipeline.getLevel());
      }, 90);
    }
  })();

  const stopWeb = () => {
    stopped = true;
    isListening = false;
    stopWatchdog();
    window.clearTimeout(restartTimer);
    if (levelTimer) window.clearInterval(levelTimer);
    onLevel?.(0);
    try {
      if (recognition) {
        recognition.onend = null;
        recognition.stop();
      }
    } catch {
      // ignore
    }
    recognition = null;
    if (nrPipeline) {
      nrPipeline.destroy();
      nrPipeline = null;
    }
  };
  stopWeb.ensureListening = () => {
    if (stopped || permissionDenied || isListening) return;
    scheduleRestart(220);
  };
  return stopWeb;
}

let sharedBeepCtx = null;

function getBeepCtx() {
  if (typeof window === "undefined") return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedBeepCtx || sharedBeepCtx.state === "closed") {
    sharedBeepCtx = new AudioCtx();
  }
  if (sharedBeepCtx.state === "suspended" && typeof sharedBeepCtx.resume === "function") {
    void sharedBeepCtx.resume().catch(() => {});
  }
  return sharedBeepCtx;
}

export function playWakeBeep() {
  if (
    typeof window !== "undefined" &&
    window.DailyExpensesSpeech &&
    typeof window.DailyExpensesSpeech.playBeep === "function"
  ) {
    try {
      window.DailyExpensesSpeech.playBeep();
      return;
    } catch {
      // Fall through to Web Audio chime
    }
  }
  try {
    const ctx = getBeepCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1174.66, now + 0.065);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  } catch {
    // Ignore audio errors on restricted devices
  }
}
