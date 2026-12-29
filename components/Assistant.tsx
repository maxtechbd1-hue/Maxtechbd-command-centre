"use client";

import { useEffect, useRef, useState } from "react";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}
interface ActionTaken {
  tool: string;
  ok: boolean;
  detail: string;
}
interface Turn {
  message: ChatMessage;
  actions?: ActionTaken[];
  error?: boolean;
}

// Questions only - a one-tap chip should never trigger an action.
const SUGGESTIONS = [
  "Which campaign is doing best?",
  "What needs my attention today?",
  "Who should I reply to first?",
  "কোন ক্যাম্পেইন সবচেয়ে খারাপ করছে?",
];

/** The model is told to answer in plain text, but sometimes slips in markdown anyway - strip it before it's shown raw. */
function plainText(s: string): string {
  return s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`/g, "").replace(/^#{1,6}\s+/gm, "").replace(/^[ \t]*[-*]\s+/gm, "• ");
}

/** Reveals a new reply word by word (whole words, so Bengali letters are never split). */
function TypedText({ text, animate, onStep, onDone }: { text: string; animate: boolean; onStep: () => void; onDone: () => void }) {
  const words = text.split(/(\s+)/);
  const [shown, setShown] = useState(animate ? 0 : words.length);

  useEffect(() => {
    if (!animate) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(words.length); onDone(); return; }
    const step = Math.max(1, Math.ceil(words.length / 60));
    let n = 0;
    const t = setInterval(() => {
      n += step;
      setShown(n);
      if (n >= words.length) { clearInterval(t); onDone(); }
    }, 30);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (animate) onStep(); }, [shown, animate, onStep]);

  return <>{animate ? words.slice(0, shown).join("") : text}</>;
}

const icon = (d: string) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const SPARK = "M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9zM19 16v4M17 18h4";
const CLOSE = "M6 6l12 12M18 6L6 18";
const EXPAND = "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7";
const SHRINK = "M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7";
const TRASH = "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13";
const SEND = "M5 12h14M13 6l6 6-6 6";

/** Floating chat assistant (Groq) - reads the live dashboard, answers in plain language, and can trigger a sync or mark a reply done. Nothing else. */
export default function Assistant({ onAction }: { onAction?: () => void }) {
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState<number | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Scroll only the chat itself - scrollIntoView can drag the whole page with it.
  const toBottom = useRef(() => { const el = bodyRef.current; if (el) el.scrollTop = el.scrollHeight; }).current;
  const doneTyping = useRef(() => setTyping(null)).current;

  useEffect(() => { if (open) toBottom(); }, [turns, open, busy, wide, typing, toBottom]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 110)}px`;
  }, [input, open, wide]);

  const close = () => { setOpen(false); setTyping(null); };

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;
    const history = [...turns.filter((t) => !t.error).map((t) => t.message), { role: "user" as const, content: text }];
    const replyIndex = turns.length + 1;
    setTurns((p) => [...p, { message: { role: "user", content: text } }]);
    setInput("");
    setTyping(null);
    setBusy(true);
    const answer = (turn: Turn) => { setTurns((p) => [...p, turn]); setTyping(replyIndex); };
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
      });
      const j = (await res.json()) as { ok: boolean; reply?: string; actions?: ActionTaken[]; error?: string };
      const done = j.actions?.filter((a) => a.ok) ?? [];
      if (done.length) onAction?.();
      if (j.ok && j.reply) answer({ message: { role: "assistant", content: plainText(j.reply) }, actions: done });
      else answer({ message: { role: "assistant", content: j.error || "Something went wrong." }, actions: done, error: true });
    } catch (e) {
      answer({ message: { role: "assistant", content: e instanceof Error ? e.message : "Failed to reach the assistant." }, error: true });
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, i: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(i);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* clipboard blocked - nothing to do */ }
  };

  const asked = turns.map((t) => t.message.content);
  const suggestions = turns.length ? SUGGESTIONS.filter((s) => !asked.includes(s)).slice(0, 2) : SUGGESTIONS;
  const chips = (
    <div className="assistant-chips">
      {suggestions.map((s) => <button key={s} className="assistant-chip" disabled={busy} onClick={() => void send(s)}>{s}</button>)}
    </div>
  );

  return (
    <div className="assistant">
      {open && (
        <div className={`assistant-panel card ${wide ? "is-wide" : ""}`} role="dialog" aria-label="Assistant" onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
          <div className="assistant-head">
            <span className="assistant-avatar">{icon(SPARK)}</span>
            <div className="assistant-title">
              <b>Assistant</b>
              <span><i className="assistant-dot" />{busy ? "Thinking…" : "Reading your live dashboard"}</span>
            </div>
            {turns.length > 0 && <button className="assistant-icon" disabled={busy} onClick={() => { setTurns([]); setTyping(null); }} aria-label="Clear chat" title="Clear chat">{icon(TRASH)}</button>}
            <button className="assistant-icon assistant-expand" onClick={() => setWide((v) => !v)} aria-label={wide ? "Shrink" : "Expand"} title={wide ? "Shrink" : "Expand"}>{icon(wide ? SHRINK : EXPAND)}</button>
            <button className="assistant-icon" onClick={close} aria-label="Close" title="Close">{icon(CLOSE)}</button>
          </div>

          <div className="assistant-body" ref={bodyRef} aria-live="polite">
            {turns.length === 0 && (
              <div className="assistant-welcome">
                <span className="assistant-avatar is-big">{icon(SPARK)}</span>
                <b>How can I help?</b>
                <p>Ask about campaigns, replies or mailboxes, in English or বাংলা. I can also sync the Sheet or mark a reply done.</p>
                {chips}
              </div>
            )}
            {turns.map((t, i) => {
              const mine = t.message.role === "user";
              return (
                <div key={i} className={`assistant-row ${mine ? "is-user" : "is-ai"}`}>
                  {!mine && <span className="assistant-avatar is-small">{icon(SPARK)}</span>}
                  <div className="assistant-col">
                    <div className={`assistant-bubble ${t.error ? "is-error" : ""}`}>
                      {mine ? t.message.content : <TypedText text={t.message.content} animate={typing === i} onStep={toBottom} onDone={doneTyping} />}
                    </div>
                    {t.actions && t.actions.length > 0 && (
                      <div className="assistant-actions">{t.actions.map((a, j) => <span key={j} className="pill good">✓ {a.detail}</span>)}</div>
                    )}
                    {!mine && !t.error && typing !== i && (
                      <button className="assistant-copy" onClick={() => void copy(t.message.content, i)}>{copied === i ? "Copied ✓" : "Copy"}</button>
                    )}
                  </div>
                </div>
              );
            })}
            {busy && (
              <div className="assistant-row is-ai">
                <span className="assistant-avatar is-small">{icon(SPARK)}</span>
                <div className="assistant-bubble assistant-dots" aria-label="Thinking"><i /><i /><i /></div>
              </div>
            )}
          </div>

          {turns.length > 0 && !busy && typing === null && chips}

          <div className="assistant-input">
            <textarea
              ref={inputRef}
              rows={1}
              placeholder="Ask a question…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input); }
              }}
            />
            <button className="assistant-send" disabled={busy || !input.trim()} onClick={() => void send(input)} aria-label="Send">{icon(SEND)}</button>
          </div>
        </div>
      )}
      <button className={`assistant-fab ${open ? "is-open" : ""}`} onClick={() => (open ? close() : setOpen(true))} aria-label={open ? "Close assistant" : "Open assistant"}>
        {icon(open ? CLOSE : SPARK)}
      </button>
    </div>
  );
}
