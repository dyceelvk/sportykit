"use client";

/**
 * "How is it going?"
 *
 * One small card, asked at most once a month: three faces, then a composer for
 * whatever they actually want to say. The answer goes to the same admin board as
 * contributions, with how many seconds they had been in the app when they
 * answered — a "love it" after four seconds means something different from a
 * "love it" after ten minutes.
 */

import React, { useState } from "react";
import { Check, Frown, Laugh, Loader2, Meh, Send, Smile, X } from "lucide-react";

/**
 * Drawn faces, not emoji: an Android build or a headless renderer without an
 * emoji font turns "😍" into an empty box, and a box cannot be read as a
 * feeling. Each face is a component so the pop animation has something solid
 * to move.
 */
const REACTIONS: { id: string; Face: typeof Smile; label: string }[] = [
  { id: "love", Face: Laugh, label: "Love it" },
  { id: "good", Face: Smile, label: "Good" },
  { id: "meh", Face: Meh, label: "Okay" },
  { id: "bad", Face: Frown, label: "Not good" },
  { id: "angry", Face: Frown, label: "Frustrating" },
];

export function SurveyPopup({
  open,
  seconds,
  artwork,
  title,
  body,
  onAnswered,
  onClose,
}: {
  open: boolean;
  /** How long they had been using the app when this appeared. */
  seconds: number;
  /** The mark, so the card is ours and not a generic form. */
  artwork?: React.ReactNode;
  /** The words this particular ask carries — the server decides which one. */
  title?: string;
  body?: string;
  /** Called when they actually answer: that is consent, and the schedule rests. */
  onAnswered?: () => void;
  onClose: () => void;
}) {
  const [reaction, setReaction] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [bump, setBump] = useState<string | null>(null);

  if (!open) return null;

  const send = async () => {
    if (!reaction && !message.trim()) return;
    setBusy(true);
    try {
      await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seconds, reaction, message: message.trim() || null }),
      });
      onAnswered?.();
      setDone(true);
      setTimeout(onClose, 1400);
    } catch {
      setDone(true);
      setTimeout(onClose, 1400);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/55 px-3 pb-3 backdrop-blur-sm sm:items-center sm:pb-0">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="survey-title"
        className="w-full max-w-md overflow-hidden rounded-3xl border border-[var(--sf-line)] bg-[var(--sf-panel)] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-4">
          {artwork ?? <span className="mt-0.5 grid h-9 w-9 place-items-center rounded-xl bg-[var(--sf-accent-wash)]">
            <img src="/sportykit-logo.svg" alt="" width={22} height={22} className="h-[22px] w-[22px]" />
          </span>}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--sf-quiet)] cursor-pointer hover:text-[var(--sf-ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pb-1">
          <h2 id="survey-title" className="mt-2 text-[18px] font-extrabold leading-tight text-[var(--sf-ink)]">
            {title ?? "Hello — how is Sportykit treating you?"}
          </h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--sf-quiet)]">
            {body ?? `You have been here about ${formatSeconds(seconds)}. We would like to know how you are finding it — tap a face, and tell us anything else in the box.`}
          </p>

          <div className="mt-3.5 grid grid-cols-5 gap-1">
            {REACTIONS.map((r) => {
              const active = reaction === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setReaction(r.id);
                    setBump(r.id);
                    setTimeout(() => setBump(null), 320);
                  }}
                  aria-pressed={active}
                  aria-label={r.label}
                  className={`flex min-w-0 flex-col items-center gap-1 rounded-2xl border px-0.5 py-2 transition-transform duration-150 cursor-pointer ${
                    active
                      ? "border-[var(--sf-accent)] bg-[var(--sf-accent-wash)] scale-[1.06]"
                      : "border-[var(--sf-line)] bg-[var(--sf-raise)]"
                  } ${bump === r.id ? "animate-[pop_320ms_ease-out]" : ""}`}
                >
                  <r.Face
                    className={`h-[22px] w-[22px] ${active ? "text-[var(--sf-accent)]" : "text-[var(--sf-quiet)]"}`}
                    aria-hidden
                  />
                  <span className="w-full text-center text-[8.5px] font-semibold leading-tight text-[var(--sf-quiet)]">
                    {r.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-end gap-2">
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value.slice(0, 2000))}
              rows={2}
              placeholder="What is working, what is not, what should we build next?"
              className="min-h-[52px] flex-1 resize-none rounded-xl border border-[var(--sf-line)] bg-[var(--sf-raise)] px-3 py-2 text-[12.5px] text-[var(--sf-ink)] placeholder:text-[var(--sf-quiet)] focus:border-[var(--sf-accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy || (!reaction && !message.trim())}
              aria-label="Send feedback"
              className="grid h-[52px] w-12 shrink-0 place-items-center rounded-xl bg-[var(--sf-accent)] text-[var(--sf-on-accent)] cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : done ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            </button>
          </div>

          <p className="mt-2 pb-4 text-[10.5px] leading-snug text-[var(--sf-quiet)]">
            {done
              ? "Thank you — that goes straight to us."
              : "No account details are attached to this, only the answer."}
          </p>
        </div>
      </div>
    </div>
  );
}

function formatSeconds(total: number): string {
  const s = Math.max(0, Math.round(total));
  if (s < 90) return `${s} seconds`;
  const m = Math.round(s / 60);
  return m === 1 ? "a minute" : `${m} minutes`;
}
