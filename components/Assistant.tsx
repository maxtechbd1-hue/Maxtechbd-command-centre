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

/** The model is told to answer in plain text, but sometimes slips in markdown anyway - strip it before it's shown raw. */
function plainText(s: string): string {
  return s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^[ \t]*[-*]\s+/gm, "• ");
}

/** Floating chat assistant (Groq) - reads the live dashboard, answers in plain language, and can trigger a sync or mark a reply done. Nothing else. */
export default function Assistant() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [turns, open, busy]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    const history = [...turns.map((t) => t.message), { role: "user" as const, content: text }];
    setTurns((p) => [...p, { message: { role: "user", content: text } }]);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
      });
      const j = (await res.json()) as { ok: boolean; reply?: string; actions?: ActionTaken[]; error?: string };
      if (j.ok && j.reply) {
        setTurns((p) => [...p, { message: { role: "assistant", content: j.reply! }, actions: j.actions?.filter((a) => a.ok) }]);
      } else {
        setTurns((p) => [...p, { message: { role: "assistant", content: j.error || "Something went wrong." }, error: true }]);
      }
    } catch (e) {
      setTurns((p) => [...p, { message: { role: "assistant", content: e instanceof Error ? e.message : "Failed to reach the assistant." }, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="assistant">
      {open && (
        <div className="assistant-panel card">
          <div className="assistant-head">
            <b>Assistant</b>
            <span className="small">Reads your live dashboard · can sync or mark a reply done</span>
            <button className="btn assistant-close" onClick={() => setOpen(false)} aria-label="Close">×</button>
          </div>
          <div className="assistant-body">
            {turns.length === 0 && <div className="empty">Ask about your campaigns, replies, or mailboxes - e.g. "কোন ক্যাম্পেইন সবচেয়ে খারাপ করছে?"</div>}
            {turns.map((t, i) => (
              <div key={i} className={`assistant-msg ${t.message.role}`}>
                <div className={`assistant-bubble ${t.error ? "warn" : ""}`}>{t.message.role === "assistant" ? plainText(t.message.content) : t.message.content}</div>
                {t.actions && t.actions.length > 0 && (
                  <div className="assistant-actions">{t.actions.map((a, j) => <span key={j} className="pill good">✓ {a.detail}</span>)}</div>
                )}
              </div>
            ))}
            {busy && <div className="assistant-msg assistant"><div className="assistant-bubble assistant-loading">Thinking…</div></div>}
            <div ref={bottomRef} />
          </div>
          <div className="assistant-input">
            <input
              placeholder="Ask a question…"
              value={input}
              disabled={busy}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void send(); }}
            />
            <button className="btn primary" disabled={busy || !input.trim()} onClick={() => void send()}>Send</button>
          </div>
        </div>
      )}
      <button className="assistant-fab" onClick={() => setOpen((v) => !v)} aria-label="Open assistant">{open ? "×" : "💬"}</button>
    </div>
  );
}
