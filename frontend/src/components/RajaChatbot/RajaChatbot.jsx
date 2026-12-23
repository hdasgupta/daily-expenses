/**
 * @file frontend/src/components/RajaChatbot/RajaChatbot.jsx
 * @description Floating text-only interactive chatbot UI for Raja that drives navigation, form/filter filling, tab switching, scrolling, pagination, and exports.
 * @exports RajaChatbot
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { MessageSquare, Mic, MicOff, Send, Trash2, X } from "lucide-react";
import {
  RAJA_ROUTES,
  canAccessRoute,
  clearAllPageFilters,
  collectPageFilterFields,
  executeRajaCommand,
  readSelectedSuggestionChips,
  removeSelectedSuggestionChip,
  selectLiveSuggestion,
  syncAndReadSuggestions,
} from "./rajaEngine";
import { isVoiceSupported, parseWakeWord, playWakeBeep, startRajaVoiceListener } from "./rajaVoice";
import "./rajaChatbot.css";

const QUICK_PROMPTS = [
  "Open Diet Chart",
  "Open filter",
  "This month recipe excel",
  "Scroll to top",
  "Next page",
  "List pages",
  "Help",
];

const RAJA_HISTORY_TTL_MS = 48 * 60 * 60 * 1000;
const RAJA_HISTORY_MAX_MESSAGES = 200;

function getRajaHistoryKey(user) {
  const uid = user?.id != null ? String(user.id) : "anon";
  return `daily-expenses:raja-chat-history:${uid}`;
}

function createWelcomeMessage() {
  return {
    id: "welcome",
    role: "bot",
    text: "Hi! I'm Raja (text-only). Tell me which page to open, filter or form to fill, section to scroll to, or page to paginate.",
    ts: Date.now(),
  };
}

function pruneRajaMessages(list, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  const cutoff = now - RAJA_HISTORY_TTL_MS;
  return list
    .filter((m) => {
      if (!m || typeof m.text !== "string") return false;
      if (m.id === "welcome") return false;
      const ts = Number(m.ts || 0);
      return Number.isFinite(ts) && ts >= cutoff;
    })
    .slice(-RAJA_HISTORY_MAX_MESSAGES)
    .map((m) => ({
      id: String(m.id || `m-${Date.now()}`),
      role: m.role === "user" ? "user" : "bot",
      text: m.text,
      ts: Number(m.ts),
      showMinimize: Boolean(m.showMinimize),
    }));
}

function loadRajaMessages(storageKey) {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [createWelcomeMessage()];
    const parsed = JSON.parse(raw);
    const recent = pruneRajaMessages(parsed);
    return recent.length > 0 ? [createWelcomeMessage(), ...recent] : [createWelcomeMessage()];
  } catch {
    return [createWelcomeMessage()];
  }
}

function saveRajaMessages(storageKey, list) {
  try {
    const recent = pruneRajaMessages(list);
    if (recent.length === 0) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(recent));
    }
  } catch {
    // ignore storage quota errors
  }
}


function renderPlainText(text) {
  // Keep replies strictly clean text (bold markers rendered lightly without rich media)
  return String(text || "").split("\n").map((line, i, arr) => (
    <React.Fragment key={i}>
      {line.replace(/\*\*/g, "")}
      {i < arr.length - 1 && <br />}
    </React.Fragment>
  ));
}

export default function RajaChatbot({ user, currentPath, navigate, mainContentRef }) {
  const [open, setOpen] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(() => {
    try {
      return window.localStorage.getItem("daily-expenses:raja-voice-enabled") === "1";
    } catch {
      return false;
    }
  });
  const [voiceStatus, setVoiceStatus] = useState("off");
  const [voiceToast, setVoiceToast] = useState("");
  const voiceAwakeUntilRef = useRef(0);
  const voiceToastTimerRef = useRef(null);
  const voiceBtnRef = useRef(null);
  const voiceToastRef = useRef(null);
  const voiceLevelDecayRef = useRef(null);
  const voiceReadyTimerRef = useRef(null);
  const voiceAwakeTimerRef = useRef(null);
  const pttHoldTimerRef = useRef(null);
  const pttStopTimerRef = useRef(null);
  const pttHeldRef = useRef(false);
  const pttTempStopRef = useRef(null);
  const pttWindowUntilRef = useRef(0);
  const pttLastInterimRef = useRef("");
  const suppressNextMicClickRef = useRef(false);
  const [voiceInterimText, setVoiceInterimText] = useState("");
  const sendMessageRef = useRef(null);
  const voiceCtxRef = useRef({ user, currentPath, navigate, mainContentRef });
  voiceCtxRef.current = { user, currentPath, navigate, mainContentRef };
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [filterSession, setFilterSession] = useState(null);
  const [inlineValue, setInlineValue] = useState("");
  const [liveSuggestions, setLiveSuggestions] = useState([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [selectedChips, setSelectedChips] = useState([]);
  const historyKey = getRajaHistoryKey(user);
  const [messages, setMessages] = useState(() => loadRajaMessages(historyKey));

  // Reload chat history when switching accounts
  useEffect(() => {
    setMessages(loadRajaMessages(historyKey));
  }, [historyKey]);

  // Persist last 48 hours of messages (excluding non-serializable pendingAction closures)
  useEffect(() => {
    saveRajaMessages(historyKey, messages);
  }, [historyKey, messages]);

  // Prune any messages older than 48 hours whenever chat opens
  useEffect(() => {
    if (!open) return;
    setMessages((prev) => {
      const recent = pruneRajaMessages(prev);
      const prevNonWelcome = prev.filter((m) => m.id !== "welcome");
      if (recent.length === prevNonWelcome.length) return prev;
      return recent.length > 0 ? [createWelcomeMessage(), ...recent] : [createWelcomeMessage()];
    });
  }, [open]);

  const listEndRef = useRef(null);
  const inputRef = useRef(null);
  const inlineInputRef = useRef(null);

  useEffect(() => {
    setFilterSession(null);
  }, [currentPath]);

  useEffect(() => {
    const activeField = filterSession?.fields?.[filterSession.index];
    if (activeField) {
      setInlineValue(activeField.rawValue ?? "");
      setTimeout(() => inlineInputRef.current?.focus(), 0);
      if (activeField.type === "suggestion") {
        setSelectedChips(
          Array.isArray(activeField.selectedItems)
            ? activeField.selectedItems
            : readSelectedSuggestionChips(mainContentRef, activeField.label),
        );
      } else {
        setSelectedChips([]);
      }
    } else {
      setInlineValue("");
      setLiveSuggestions([]);
      setSelectedChips([]);
    }
  }, [filterSession]);

  // Fetch live React autocomplete suggestions as user types in a suggestion filter (e.g., ingredients)
  useEffect(() => {
    const activeField = filterSession?.fields?.[filterSession.index];
    if (!activeField || activeField.type !== "suggestion") {
      setLiveSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSuggestionsLoading(true);
      try {
        const items = await syncAndReadSuggestions(mainContentRef, activeField.label, inlineValue);
        if (!cancelled) setLiveSuggestions(items);
      } catch {
        if (!cancelled) setLiveSuggestions([]);
      } finally {
        if (!cancelled) setSuggestionsLoading(false);
      }
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filterSession, inlineValue, mainContentRef]);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: "smooth" });
      if (!filterSession) {
        inputRef.current?.focus();
      }
    }
  }, [open, messages, filterSession]);

  const openSuggestions = useMemo(() => {
    if (filterSession) return [];
    const match = input.match(/^open\s+(.*)$/i);
    if (!match) return [];
    const q = String(match[1] || "").trim().toLowerCase();

    const allowedRoutes = RAJA_ROUTES.filter((r) => canAccessRoute(user, r)).map((r) => ({
      key: r.path,
      label: r.label,
      path: r.path,
      command: `open ${r.label}`,
      synonyms: r.synonyms || [],
    }));

    const filterAction = {
      key: "__open_filter__",
      label: "Filter (current page)",
      path: "open filter",
      command: "open filter",
      synonyms: ["filter", "filters"],
    };

    const pool = [filterAction, ...allowedRoutes];
    if (!q) return pool;
    return pool.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q) ||
        item.synonyms.some((s) => s.toLowerCase().includes(q)),
    );
  }, [input, user, filterSession]);

  // Keep active <select> options live-synced if an async fetch (e.g., /meta/items/:categoryId) completes after step opens
  useEffect(() => {
    const activeField = filterSession?.fields?.[filterSession.index];
    if (!activeField || activeField.type !== "select") return undefined;
    const root = mainContentRef?.current || document.querySelector(".main-content");
    if (!root || typeof MutationObserver === "undefined") return undefined;

    let timer = null;
    const syncOptions = () => {
      const { fields: liveFields } = collectPageFilterFields(root);
      const match =
        liveFields.find(
          (f) => f.labelNorm === activeField.labelNorm && f.type === "select",
        ) || liveFields.find((f) => f.labelNorm === activeField.labelNorm);
      if (!match) return;
      const oldSig = (activeField.options || []).map((o) => `${o.value}:${o.label}`).join("|");
      const newSig = (match.options || []).map((o) => `${o.value}:${o.label}`).join("|");
      if (oldSig !== newSig) {
        setFilterSession((prev) => {
          if (!prev) return prev;
          const idx = prev.index;
          if (!prev.fields[idx]) return prev;
          const updated = prev.fields.map((f, i) => (i === idx ? { ...f, ...match } : f));
          return { ...prev, fields: updated };
        });
      }
    };

    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(syncOptions, 80);
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [filterSession, mainContentRef]);

  const sendMessage = async (rawText) => {
    const text = String(rawText ?? input).trim();
    if (!text || busy) return;

    setInput("");
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text, ts: Date.now() }]);
    setBusy(true);
    try {
      const result = await executeRajaCommand(text, {
        user,
        currentPath,
        navigate,
        mainContentRef,
        filterSession,
      });
      if ("filterSession" in (result || {})) {
        setFilterSession(result.filterSession || null);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          role: "bot",
          text: result?.reply || "Done.",
          ts: Date.now(),
          pendingAction: result?.pendingAction || null,
          showMinimize: Boolean(result?.showMinimize),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "bot",
          text: err?.message || "Something went wrong while running that action.",
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  sendMessageRef.current = sendMessage;

  const showVoiceToast = (msg, durationMs = 4200) => {
    setVoiceToast(String(msg || ""));
    window.clearTimeout(voiceToastTimerRef.current);
    voiceToastTimerRef.current = window.setTimeout(() => setVoiceToast(""), durationMs);
  };

  useEffect(() => {
    try {
      if (voiceEnabled) window.localStorage.setItem("daily-expenses:raja-voice-enabled", "1");
      else window.localStorage.removeItem("daily-expenses:raja-voice-enabled");
    } catch {
      // ignore storage errors
    }
    if (!voiceEnabled) {
      setVoiceStatus("off");
      voiceAwakeUntilRef.current = 0;
      return undefined;
    }
    if (!isVoiceSupported()) {
      setVoiceStatus("error");
      showVoiceToast("Speech recognition is not supported on this device.");
      return undefined;
    }

    const applyVoiceLevel = (level) => {
      const clamped = Math.max(0, Math.min(1, Number(level) || 0));
      const str = clamped.toFixed(2);
      if (voiceBtnRef.current) {
        voiceBtnRef.current.style.setProperty("--raja-voice-level", str);
        voiceBtnRef.current.classList.toggle("is-speaking", clamped > 0.14);
      }
      if (voiceToastRef.current) {
        voiceToastRef.current.style.setProperty("--raja-voice-level", str);
      }
      window.clearTimeout(voiceLevelDecayRef.current);
      if (clamped > 0.05) {
        voiceLevelDecayRef.current = window.setTimeout(() => {
          if (voiceBtnRef.current) {
            voiceBtnRef.current.style.setProperty("--raja-voice-level", "0");
            voiceBtnRef.current.classList.remove("is-speaking");
          }
          if (voiceToastRef.current) {
            voiceToastRef.current.style.setProperty("--raja-voice-level", "0");
          }
        }, 420);
      }
    };

    const stop = startRajaVoiceListener({
      lang: "en-IN",
      onStatus: (st) => setVoiceStatus(st),
      onLevel: applyVoiceLevel,
      onInterimTranscript: (interim) => {
        const text = String(interim || "").trim();
        setVoiceInterimText(text);
        if (!text) return;
        if (pttHeldRef.current || Date.now() < pttWindowUntilRef.current) {
          pttLastInterimRef.current = text;
        }
        // Always show live speech being heard on screen
        showVoiceToast(`Listening: "${text.slice(0, 120)}"`, 2800);
      },
      onError: (msg) => {
        applyVoiceLevel(0);
        setVoiceStatus("error");
        showVoiceToast(msg);
      },
      onFinalTranscript: async (transcript) => {
        const now = Date.now();
        const wake = parseWakeWord(transcript);
        const inPtt = pttHeldRef.current || now < pttWindowUntilRef.current;

        let commandToRun = "";
        if (inPtt) {
          // Press-and-hold mode: execute directly WITHOUT requiring "Hey Raja"
          pttWindowUntilRef.current = 0;
          pttLastInterimRef.current = "";
          commandToRun = wake.woke && wake.command ? wake.command : transcript;
        } else if (wake.woke) {
          playWakeBeep();
          if (wake.command) {
            voiceAwakeUntilRef.current = 0;
            commandToRun = wake.command;
          } else {
            // Bare "Hey Raja" -> listen for the command for the next 8 seconds without opening chat
            voiceAwakeUntilRef.current = now + 8000;
            setVoiceStatus("awake");
            showVoiceToast('Listening… say your command (no need to open chat).', 7500);
            window.setTimeout(() => {
              if (Date.now() >= voiceAwakeUntilRef.current) {
                setVoiceStatus((prev) => (prev === "awake" ? "listening" : prev));
              }
            }, 8200);
            return;
          }
        } else if (now < voiceAwakeUntilRef.current) {
          voiceAwakeUntilRef.current = 0;
          setVoiceStatus("listening");
          commandToRun = transcript;
        } else {
          setVoiceInterimText("");
          showVoiceToast(`Heard: "${String(transcript || "").trim().slice(0, 120)}"`, 2600);
          return;
        }

        if (!commandToRun) return;
        setVoiceInterimText("");
        window.clearTimeout(voiceReadyTimerRef.current);
        window.clearTimeout(voiceAwakeTimerRef.current);
        showVoiceToast(`Raja heard: "${commandToRun}"`, 2500);

        // Execute silently WITHOUT opening the chat panel
        const tsUser = Date.now();
        setMessages((prev) => [
          ...prev,
          { id: `vu-${tsUser}`, role: "user", text: commandToRun, ts: tsUser },
        ]);
        try {
          const ctx = voiceCtxRef.current;
          const result = await executeRajaCommand(commandToRun, {
            user: ctx.user,
            currentPath: ctx.currentPath,
            navigate: ctx.navigate,
            mainContentRef: ctx.mainContentRef,
            filterSession: null,
          });
          const replyText = String(result?.reply || "Done.").replace(/\*\*/g, "");
          setMessages((prev) => [
            ...prev,
            { id: `vb-${Date.now()}`, role: "bot", text: replyText, ts: Date.now() },
          ]);
          showVoiceToast(`Raja: ${replyText.split("\n")[0].slice(0, 110)}`, 2800);
        } catch (err) {
          showVoiceToast(`Raja error: ${err?.message || "Could not run command"}`, 2800);
        } finally {
          // Immediately re-arm the mic and keep an 8-second awake window for the next command
          if (typeof stop.ensureListening === "function") {
            stop.ensureListening();
          }
          voiceAwakeUntilRef.current = Date.now() + 8000;
          setVoiceStatus("awake");
          window.clearTimeout(voiceReadyTimerRef.current);
          voiceReadyTimerRef.current = window.setTimeout(() => {
            if (Date.now() < voiceAwakeUntilRef.current) {
              showVoiceToast("Ready — listening for your next command…", 5000);
            }
          }, 2600);
          window.clearTimeout(voiceAwakeTimerRef.current);
          voiceAwakeTimerRef.current = window.setTimeout(() => {
            if (Date.now() >= voiceAwakeUntilRef.current) {
              setVoiceStatus((prev) => (prev === "awake" ? "listening" : prev));
            }
          }, 8200);
        }
      },
    });

    return () => {
      stop();
      applyVoiceLevel(0);
      window.clearTimeout(voiceLevelDecayRef.current);
      window.clearTimeout(voiceReadyTimerRef.current);
      window.clearTimeout(voiceAwakeTimerRef.current);
      window.clearTimeout(voiceToastTimerRef.current);
    };
  }, [voiceEnabled]);

  const runDirectVoiceCommand = async (rawCmd) => {
    const commandToRun = String(rawCmd || "").trim();
    if (!commandToRun) return;
    showVoiceToast(`Raja heard: "${commandToRun}"`, 2500);
    const tsUser = Date.now();
    setMessages((prev) => [
      ...prev,
      { id: `vu-${tsUser}`, role: "user", text: commandToRun, ts: tsUser },
    ]);
    try {
      const ctx = voiceCtxRef.current;
      const result = await executeRajaCommand(commandToRun, {
        user: ctx.user,
        currentPath: ctx.currentPath,
        navigate: ctx.navigate,
        mainContentRef: ctx.mainContentRef,
        filterSession: null,
      });
      const replyText = String(result?.reply || "Done.").replace(/\*\*/g, "");
      setMessages((prev) => [
        ...prev,
        { id: `vb-${Date.now()}`, role: "bot", text: replyText, ts: Date.now() },
      ]);
      showVoiceToast(`Raja: ${replyText.split("\n")[0].slice(0, 110)}`, 3200);
    } catch (err) {
      showVoiceToast(`Raja error: ${err?.message || "Could not run command"}`, 3200);
    }
  };

  const stopTempPttListener = () => {
    window.clearTimeout(pttStopTimerRef.current);
    pttStopTimerRef.current = null;
    const stopFn = pttTempStopRef.current;
    pttTempStopRef.current = null;
    if (stopFn) {
      try {
        stopFn();
      } catch {
        // ignore
      }
    }
    if (voiceBtnRef.current) {
      voiceBtnRef.current.style.setProperty("--raja-voice-level", "0");
      voiceBtnRef.current.classList.remove("is-speaking");
    }
    if (voiceToastRef.current) {
      voiceToastRef.current.style.setProperty("--raja-voice-level", "0");
    }
    setVoiceInterimText("");
    if (!voiceEnabled) {
      setVoiceStatus("off");
    }
  };

  const beginPttHold = () => {
    if (!isVoiceSupported()) {
      showVoiceToast("Speech recognition is not supported on this device.");
      return;
    }
    suppressNextMicClickRef.current = true;
    pttHeldRef.current = true;
    pttWindowUntilRef.current = Date.now() + 15000;
    pttLastInterimRef.current = "";
    window.clearTimeout(pttStopTimerRef.current);
    playWakeBeep();
    setVoiceStatus("awake");
    showVoiceToast("Listening… say your command & release.", 10000);

    // If hands-free mode is OFF, spin up a temporary listener just for this hold
    if (!voiceEnabled && !pttTempStopRef.current) {
      const tempStop = startRajaVoiceListener({
        lang: "en-IN",
        onStatus: (st) => {
          if (st === "listening") setVoiceStatus("awake");
          else if (st === "error") setVoiceStatus("error");
        },
        onLevel: (level) => {
          const clamped = Math.max(0, Math.min(1, Number(level) || 0));
          const str = clamped.toFixed(2);
          if (voiceBtnRef.current) {
            voiceBtnRef.current.style.setProperty("--raja-voice-level", str);
            voiceBtnRef.current.classList.toggle("is-speaking", clamped > 0.14);
          }
          if (voiceToastRef.current) {
            voiceToastRef.current.style.setProperty("--raja-voice-level", str);
          }
        },
        onInterimTranscript: (interim) => {
          const t = String(interim || "").trim();
          setVoiceInterimText(t);
          if (!t) return;
          pttLastInterimRef.current = t;
          showVoiceToast(`Listening: "${t.slice(0, 120)}"`, 4000);
        },
        onError: (msg) => {
          showVoiceToast(msg, 3500);
          stopTempPttListener();
        },
        onFinalTranscript: async (transcript) => {
          const text = String(transcript || "").trim();
          if (!text) return;
          pttLastInterimRef.current = "";
          const wake = parseWakeWord(text);
          const cmd = wake.woke && wake.command ? wake.command : text;
          // If the user is still holding the button, keep listening for follow-up utterances;
          // otherwise close the temporary listener right after finalizing this command.
          if (!pttHeldRef.current) {
            pttWindowUntilRef.current = 0;
            window.setTimeout(() => {
              if (!pttHeldRef.current) stopTempPttListener();
            }, 0);
          } else {
            pttWindowUntilRef.current = Date.now() + 15000;
          }
          await runDirectVoiceCommand(cmd);
        },
      });
      pttTempStopRef.current = tempStop;
    }
  };

  const endPttHold = () => {
    window.clearTimeout(pttHoldTimerRef.current);
    pttHoldTimerRef.current = null;
    if (!pttHeldRef.current) return;
    pttHeldRef.current = false;
    // Allow 2.8 s for the recognizer to finalize what was just spoken
    pttWindowUntilRef.current = Date.now() + 2800;
    if (voiceEnabled) {
      showVoiceToast("Processing command…", 2000);
      window.setTimeout(() => {
        if (Date.now() >= voiceAwakeUntilRef.current) {
          setVoiceStatus((prev) => (prev === "awake" ? "listening" : prev));
        }
      }, 2900);
    } else {
      window.clearTimeout(pttStopTimerRef.current);
      pttStopTimerRef.current = window.setTimeout(async () => {
        const fallback = pttLastInterimRef.current;
        pttLastInterimRef.current = "";
        pttWindowUntilRef.current = 0;
        stopTempPttListener();
        if (fallback) {
          const wake = parseWakeWord(fallback);
          await runDirectVoiceCommand(wake.woke && wake.command ? wake.command : fallback);
        }
      }, 2800);
    }
  };

  const handleMicPointerDown = (e) => {
    if (e.button != null && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    suppressNextMicClickRef.current = false;
    window.clearTimeout(pttHoldTimerRef.current);
    window.clearTimeout(pttStopTimerRef.current);
    pttHoldTimerRef.current = window.setTimeout(() => {
      beginPttHold();
    }, 150);
  };

  const handleMicPointerUp = () => {
    endPttHold();
  };

  const handleConfirm = async (msgId, pendingAction) => {
    if (!pendingAction?.action) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, pendingAction: null } : m)),
    );
    const res = await pendingAction.action();
    setMessages((prev) => [
      ...prev,
      { id: `c-${Date.now()}`, role: "bot", text: res?.reply || "Confirmed.", ts: Date.now() },
    ]);
  };

  const handleCancel = (msgId) => {
    setMessages((prev) => [
      ...prev.map((m) => (m.id === msgId ? { ...m, pendingAction: null } : m)),
      { id: `x-${Date.now()}`, role: "bot", text: "Cancelled. No changes were made.", ts: Date.now() },
    ]);
  };

  return (
    <div className="raja-widget" aria-live="polite">
      {open && (
        <section className="raja-panel" aria-label="Raja text-only assistant">
          <header className="raja-header">
            <div>
              <div className="raja-title">Raja</div>
              <div className="raja-subtitle">Text-only app assistant</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <button
                type="button"
                className="raja-close-btn"
                onClick={() => {
                  setFilterSession(null);
                  setMessages([createWelcomeMessage()]);
                  saveRajaMessages(historyKey, []);
                }}
                title="Clear chat history"
                aria-label="Clear Raja chat history"
              >
                <Trash2 size={15} />
              </button>
              <button
                type="button"
                className="raja-close-btn"
                onClick={() => setOpen(false)}
                aria-label="Close Raja chat"
              >
                <X size={16} />
              </button>
            </div>
          </header>

          <div className="raja-messages">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`raja-msg ${msg.role === "user" ? "raja-msg-user" : "raja-msg-bot"}`}
              >
                <div className="raja-bubble">{renderPlainText(msg.text)}</div>
                {msg.pendingAction && (
                  <div className="raja-confirm-row">
                    <button
                      type="button"
                      className="primary raja-confirm-btn"
                      disabled={busy}
                      onClick={() => void handleConfirm(msg.id, msg.pendingAction)}
                    >
                      {msg.pendingAction.confirmLabel || "Confirm"}
                    </button>
                    <button
                      type="button"
                      className="secondary raja-confirm-btn"
                      disabled={busy}
                      onClick={() => handleCancel(msg.id)}
                    >
                      {msg.pendingAction.cancelLabel || "Cancel"}
                    </button>
                  </div>
                )}
                {msg.showMinimize && (
                  <div className="raja-confirm-row">
                    <button
                      type="button"
                      className="primary raja-confirm-btn"
                      onClick={() => setOpen(false)}
                    >
                      Minimize Raja
                    </button>
                    <button
                      type="button"
                      className="secondary raja-confirm-btn"
                      disabled={busy}
                      onClick={async () => {
                        const res = await clearAllPageFilters(mainContentRef);
                        setSelectedChips([]);
                        setLiveSuggestions([]);
                        setMessages((prev) => [
                          ...prev,
                          {
                            id: `clr-${Date.now()}`,
                            role: "bot",
                            text: res?.reply || "Cleared all filters.",
                          },
                        ]);
                      }}
                    >
                      Clear All Filters
                    </button>
                  </div>
                )}
              </div>
            ))}
            {filterSession?.fields?.[filterSession.index] && (() => {
              const field = filterSession.fields[filterSession.index];
              const listId = field.suggestions?.length
                ? `raja-datalist-${filterSession.index}`
                : undefined;
              return (
                <div className="raja-msg raja-msg-bot raja-inline-wrap">
                  <div className="raja-bubble raja-inline-filter">
                    {field.type !== "suggestion" && field.currentValue && (
                      <div className="raja-current-value">
                        Current: <strong>{field.currentValue}</strong>
                      </div>
                    )}
                    {field.type === "checkbox" ? (
                      <div className="raja-inline-tabs">
                        {[
                          { value: "on", label: "On", active: Boolean(field.checked) },
                          { value: "off", label: "Off", active: !field.checked },
                        ].map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            className={`raja-inline-tab${opt.active ? " is-active" : ""}`}
                            disabled={busy}
                            onClick={() => void sendMessage(opt.value)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    ) : field.type === "tabs" ? (
                      <div className="raja-inline-tabs">
                        {(field.options || []).map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            className={`raja-inline-tab${opt.active ? " is-active" : ""}`}
                            disabled={busy}
                            onClick={() => void sendMessage(opt.value)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    ) : field.type === "select" ? (
                      <select
                        value={inlineValue}
                        disabled={busy}
                        onChange={(e) => setInlineValue(e.target.value)}
                      >
                        {(field.options || []).map((opt) => (
                          <option key={`${opt.value}-${opt.label}`} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : field.type === "suggestion" ? (
                      <>
                        {selectedChips.length > 0 && (
                          <div className="raja-selected-chips">
                            <span className="raja-suggestion-hint">Selected:</span>
                            {selectedChips.map((chip) => (
                              <span key={chip} className="raja-selected-chip">
                                {chip}
                                <button
                                  type="button"
                                  aria-label={`Remove ${chip}`}
                                  disabled={busy}
                                  onClick={async () => {
                                    const res = await removeSelectedSuggestionChip(
                                      mainContentRef,
                                      field.label,
                                      chip,
                                    );
                                    if (res.ok) {
                                      setSelectedChips(
                                        readSelectedSuggestionChips(mainContentRef, field.label),
                                      );
                                      const refreshed = await syncAndReadSuggestions(
                                        mainContentRef,
                                        field.label,
                                        inlineValue,
                                      );
                                      setLiveSuggestions(refreshed);
                                    }
                                  }}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                        <input
                          ref={inlineInputRef}
                          type="text"
                          value={inlineValue}
                          placeholder={field.placeholder || `Search ${field.label}…`}
                          disabled={busy}
                          onChange={(e) => setInlineValue(e.target.value)}
                        />
                        <div className="raja-suggestion-list">
                          {suggestionsLoading ? (
                            <span className="raja-suggestion-hint">Loading suggestions…</span>
                          ) : liveSuggestions.length > 0 ? (
                            liveSuggestions.map((item) => (
                              <button
                                key={item}
                                type="button"
                                className="raja-inline-tab"
                                disabled={busy}
                                onClick={async () => {
                                  const res = await selectLiveSuggestion(
                                    mainContentRef,
                                    field.label,
                                    item,
                                  );
                                  if (res.ok) {
                                    setMessages((prev) => [
                                      ...prev,
                                      {
                                        id: `s-${Date.now()}`,
                                        role: "bot",
                                        text: `Added "${res.label}" to ${field.label}. Pick another or tap Next.`,
                                      },
                                    ]);
                                    setSelectedChips(
                                      Array.isArray(res.selectedItems) && res.selectedItems.length
                                        ? res.selectedItems
                                        : readSelectedSuggestionChips(mainContentRef, field.label),
                                    );
                                    setInlineValue("");
                                    const refreshed = await syncAndReadSuggestions(
                                      mainContentRef,
                                      field.label,
                                      "",
                                    );
                                    setLiveSuggestions(refreshed);
                                    inlineInputRef.current?.focus();
                                  }
                                }}
                              >
                                + {item}
                              </button>
                            ))
                          ) : (
                            <span className="raja-suggestion-hint">No matching suggestions</span>
                          )}
                        </div>
                      </>
                    ) : field.type === "textarea" ? (
                      <textarea
                        ref={inlineInputRef}
                        rows={2}
                        value={inlineValue}
                        placeholder={field.placeholder || `Enter ${field.label}…`}
                        disabled={busy}
                        onChange={(e) => setInlineValue(e.target.value)}
                      />
                    ) : (
                      <>
                        <input
                          ref={inlineInputRef}
                          type={
                            ["date", "number", "search", "email", "tel", "time"].includes(field.type)
                              ? field.type
                              : "text"
                          }
                          value={inlineValue}
                          min={field.min}
                          max={field.max}
                          step={field.step}
                          list={listId}
                          placeholder={field.placeholder || `Enter ${field.label}…`}
                          disabled={busy}
                          onChange={(e) => setInlineValue(e.target.value)}
                        />
                        {listId && (
                          <datalist id={listId}>
                            {field.suggestions.map((s) => (
                              <option key={s} value={s} />
                            ))}
                          </datalist>
                        )}
                      </>
                    )}

                    <div className="raja-inline-actions">
                      {field.type !== "tabs" && field.type !== "suggestion" && field.type !== "checkbox" && (
                        <button
                          type="button"
                          className="primary raja-confirm-btn"
                          disabled={busy}
                          onClick={() => {
                            if (field.type === "select") {
                              const picked = (field.options || []).find(
                                (o) => String(o.value) === String(inlineValue),
                              );
                              void sendMessage(picked?.label || inlineValue);
                            } else {
                              void sendMessage(inlineValue);
                            }
                          }}
                        >
                          Apply
                        </button>
                      )}
                      <button
                        type="button"
                        className="secondary raja-confirm-btn"
                        disabled={busy}
                        onClick={() => void sendMessage("skip")}
                      >
                        {field.type === "suggestion" ? "Next" : "Skip"}
                      </button>
                      <button
                        type="button"
                        className="secondary raja-confirm-btn"
                        disabled={busy}
                        onClick={() => void sendMessage("cancel")}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
            <div ref={listEndRef} />
          </div>

          <div className="raja-chips">
            {QUICK_PROMPTS.map((chip) => (
              <button
                key={chip}
                type="button"
                className="raja-chip"
                disabled={busy}
                onClick={() => void sendMessage(chip)}
              >
                {chip}
              </button>
            ))}
          </div>

          {openSuggestions.length > 0 && (
            <div className="raja-open-menu" role="listbox" aria-label="Pages to open">
              {openSuggestions.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  className="raja-open-item"
                  disabled={busy}
                  onClick={() => void sendMessage(item.command)}
                >
                  <span>{item.label}</span>
                  <span className="raja-open-path">{item.path}</span>
                </button>
              ))}
            </div>
          )}

          <form
            className="raja-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={filterSession ? "Enter filter value, skip, or cancel…" : "Type a command for Raja…"}
              aria-label="Type a text message for Raja"
              disabled={busy}
            />
            <button
              type="submit"
              className="raja-send-btn"
              disabled={busy || !input.trim()}
              aria-label="Send message"
            >
              <Send size={15} />
            </button>
          </form>
        </section>
      )}

      {!open && voiceToast ? (
        <div ref={voiceToastRef} className="raja-voice-toast" role="status" aria-live="polite">
          {(voiceEnabled || voiceStatus === "awake") && (voiceStatus === "listening" || voiceStatus === "awake") && (
            <span className="raja-voice-eq" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          )}
          <span>
            {voiceToast}
            {voiceInterimText ? <span className="raja-voice-cursor" aria-hidden="true" /> : null}
          </span>
        </div>
      ) : null}

      {!open && (
        <div className="raja-fab-group">
          <button
            ref={voiceBtnRef}
            type="button"
            className={`raja-voice-btn${voiceStatus === "awake" ? " is-awake" : voiceEnabled ? " is-on" : ""}`}
            onPointerDown={handleMicPointerDown}
            onPointerUp={handleMicPointerUp}
            onPointerCancel={handleMicPointerUp}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (suppressNextMicClickRef.current) {
                suppressNextMicClickRef.current = false;
                return;
              }
              setVoiceEnabled((prev) => {
                const next = !prev;
                if (next) {
                  playWakeBeep();
                  showVoiceToast('Listening for "Hey Raja"… (or hold mic to speak directly)', 3500);
                }
                else showVoiceToast("Voice commands muted. Hold mic to speak anytime.", 2500);
                return next;
              });
            }}
            title={
              voiceEnabled
                ? 'Listening for "Hey Raja" (tap to mute, hold to speak directly)'
                : 'Tap for "Hey Raja" mode, or press & hold to speak a command'
            }
            aria-label={voiceEnabled ? "Disable Hey Raja voice commands or hold to speak" : "Enable Hey Raja voice commands or hold to speak"}
          >
            {voiceEnabled || voiceStatus === "awake" ? <Mic size={18} /> : <MicOff size={18} />}
          </button>
          <button
            type="button"
            className="raja-fab"
            onClick={() => setOpen(true)}
            aria-label="Open Raja assistant"
          >
            <MessageSquare size={18} />
            <span>Raja</span>
          </button>
        </div>
      )}
    </div>
  );
}
