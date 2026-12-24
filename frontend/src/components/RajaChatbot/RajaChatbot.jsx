/**
 * @file frontend/src/components/RajaChatbot/RajaChatbot.jsx
 * @description Floating read-only Q&A chatbot UI for Raja that answers questions about Daily Expenses without running app events.
 * @exports RajaChatbot
 */

import React, { useEffect, useRef, useState } from "react";
import { Info, MessageSquare, Send, Trash2, X } from "lucide-react";
import { api } from "../../lib/api";
import { answerFeatureQuestion } from "./rajaKnowledge";
import "./rajaChatbot.css";

const QUICK_PROMPTS = [
  "What can this app do?",
  "How do Everyday & Holiday themes work?",
  "How do I stop animations?",
  "What does Non-collapsible mode do?",
  "How do reminders work?",
  "How do I export reports?",
];

const ACTION_REQUEST_RE =
  /^(open|go to|navigate|take me to|scroll|next page|prev page|previous page|page \d+|click|press|submit|save|delete|remove|clear|download|export|fill|set |turn on|turn off|switch to)\b/i;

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
    text: "Hi! I'm Raja, your app Q&A assistant. Ask me how Daily Expenses features, settings, themes, reports, or gestures work. I only answer questions and cannot run app actions, open pages, or change data.",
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
  return String(text || "")
    .split("\n")
    .map((line, i, arr) => (
      <React.Fragment key={i}>
        {line.replace(/\*\*/g, "")}
        {i < arr.length - 1 && <br />}
      </React.Fragment>
    ));
}

async function askRajaQuestion(text, currentPath) {
  const clean = String(text || "").trim();
  const lower = clean.toLowerCase();

  if (/^(hi|hello|hey|namaste|help)\b/.test(lower) && clean.split(/\s+/).length <= 3) {
    return "Ask me anything about how Daily Expenses works — for example:\n• What can this app do?\n• How do Everyday & Holiday themes work?\n• How do reminders work?\n• How do Backup & Restore work?\n\nNote: I only answer questions and do not run app actions.";
  }

  // If the user explicitly asks Raja to perform an app event, clarify read-only scope first
  if (ACTION_REQUEST_RE.test(clean) && !clean.includes("?")) {
    const related = answerFeatureQuestion(clean, { allowFallback: true });
    const prefix =
      "I only answer questions about the app and can't perform actions like opening pages, filling filters, scrolling, or downloading files.";
    return related
      ? `${prefix}\n\nHere's how that feature works:\n${related}`
      : `${prefix} Please use the navigation menu or page buttons directly, or ask me how a feature works.`;
  }

  // 1. Offline knowledge base
  const offlineAnswer = answerFeatureQuestion(clean, { allowFallback: true });
  if (offlineAnswer) {
    return offlineAnswer;
  }

  // 2. Optional AI Q&A fallback (strictly answer-only)
  try {
    const resp = await api("/raja/interpret", {
      method: "POST",
      body: JSON.stringify({
        command: clean,
        currentPath: String(currentPath || "/"),
      }),
      silent: true,
    });
    if (resp?.action?.type === "answer" && resp.action.reply) {
      return resp.action.reply;
    }
  } catch {
    // ignore AI fallback errors and show friendly guidance below
  }

  return "I couldn't find an exact answer for that in my app guide. Try asking about a feature like Expenses, Marketing List, Inventory, Diet Chart, Reports, Reminders, Themes, Animations, Collapsibility, or Backup & Restore — or check the FAQ page from the Help menu.";
}

export default function RajaChatbot({ user, currentPath }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const historyKey = getRajaHistoryKey(user);
  const [messages, setMessages] = useState(() => loadRajaMessages(historyKey));

  const listEndRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    setMessages(loadRajaMessages(historyKey));
  }, [historyKey]);

  useEffect(() => {
    saveRajaMessages(historyKey, messages);
  }, [historyKey, messages]);

  useEffect(() => {
    if (!open) return;
    setMessages((prev) => {
      const recent = pruneRajaMessages(prev);
      const prevNonWelcome = prev.filter((m) => m.id !== "welcome");
      if (recent.length === prevNonWelcome.length) return prev;
      return recent.length > 0 ? [createWelcomeMessage(), ...recent] : [createWelcomeMessage()];
    });
  }, [open]);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: "smooth" });
      inputRef.current?.focus();
    }
  }, [open, messages]);

  const sendMessage = async (rawText) => {
    const text = String(rawText ?? input).trim();
    if (!text || busy) return;

    setInput("");
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text, ts: Date.now() }]);
    setBusy(true);
    try {
      const reply = await askRajaQuestion(text, currentPath);
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          role: "bot",
          text: reply,
          ts: Date.now(),
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "bot",
          text: "Sorry, I couldn't answer that right now. Please try again or check the FAQ page.",
          ts: Date.now(),
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="raja-widget" aria-live="polite">
      {open && (
        <section className="raja-panel" aria-label="Raja app Q&A assistant">
          <header className="raja-header">
            <div>
              <div className="raja-title">Raja</div>
              <div className="raja-subtitle">App Q&amp;A only · no app actions</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <button
                type="button"
                className="raja-close-btn"
                onClick={() => {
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

          <div className="raja-readonly-banner" role="note">
            <Info size={14} aria-hidden="true" />
            <span>
              Ask questions about how the app works. Raja does not open pages, fill forms, or run
              actions.
            </span>
          </div>

          <div className="raja-messages">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`raja-msg ${msg.role === "user" ? "raja-msg-user" : "raja-msg-bot"}`}
              >
                <div className="raja-bubble">{renderPlainText(msg.text)}</div>
              </div>
            ))}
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
              placeholder="Ask a question about the app…"
              aria-label="Ask Raja a question about the app"
              disabled={busy}
            />
            <button
              type="submit"
              className="raja-send-btn"
              disabled={busy || !input.trim()}
              aria-label="Send question"
            >
              <Send size={15} />
            </button>
          </form>
        </section>
      )}

      {!open && (
        <button
          type="button"
          className="raja-fab"
          onClick={() => setOpen(true)}
          aria-label="Open Raja app Q&A assistant"
        >
          <MessageSquare size={18} />
          <span>Raja · Q&amp;A</span>
        </button>
      )}
    </div>
  );
}
