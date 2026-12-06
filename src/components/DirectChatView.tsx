"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { uploadFile } from "@/lib/upload-client";
import {
  ArrowLeft,
  Home,
  Mic,
  Search,
  Send,
  Square,
  UserPlus,
  Loader2,
  CheckCheck,
  Hash,
  Play,
  Pause,
} from "lucide-react";
import { WatchTogether } from "./WatchTogether";

/**
 * One-to-one chat between two Sportykit users, reachable only by the permanent
 * user code.
 *
 * Layout contract (this is the bit that kept breaking):
 *   • the whole screen is `h-full min-h-0 flex flex-col overflow-hidden`
 *   • the message list is the only scroller — `flex-1 min-h-0 overflow-y-auto`
 *   • the composer is a `shrink-0` sibling, so it is welded to the bottom
 *   • the app's bottom tabs are hidden while this is open (SportykitApp owns that)
 *
 * Nothing here uses `position: sticky`, which silently dies inside an
 * `overflow-hidden` parent.
 */

interface Person {
  id: number;
  fullName: string;
  username: string;
  userCode: string;
  avatarUrl: string | null;
}

interface Thread {
  id: string;
  other: Person;
  lastMessage: string | null;
  lastKind: string | null;
  lastAt: string | null;
  unread: number;
}

interface Msg {
  id: number;
  threadId: string;
  senderId: number;
  kind: "text" | "image" | "voice";
  body: string;
  mediaUrl: string | null;
  durationSeconds: number | null;
  createdAt: string;
  mine: boolean;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });

function Avatar({ person, size = 38 }: { person: Person; size?: number }) {
  if (person.avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={person.avatarUrl}
        alt={person.fullName}
        width={size}
        height={size}
        className="rounded-full object-cover shrink-0"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className="rounded-full bg-gradient-to-br from-cyan-500 to-purple-600 flex items-center justify-center text-white font-extrabold shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials(person.fullName)}
    </div>
  );
}

/** Voice notes are plain <audio>; the waveform is decorative, not fake data. */
function VoiceBubble({ msg }: { msg: Msg }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  return (
    <div className="flex items-center gap-2 min-w-[170px]">
      <button
        type="button"
        onClick={() => {
          const el = audio.current;
          if (!el) return;
          if (el.paused) {
            void el.play();
            setPlaying(true);
          } else {
            el.pause();
            setPlaying(false);
          }
        }}
        className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0 cursor-pointer"
        aria-label={playing ? "Pause voice note" : "Play voice note"}
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
      </button>
      <div className="flex items-end gap-[2px] h-6">
        {Array.from({ length: 22 }).map((_, i) => (
          <span
            key={i}
            className={`w-[2px] rounded-full ${playing ? "bg-cyan-300" : "bg-white/45"}`}
            style={{ height: `${5 + ((i * 7) % 17)}px` }}
          />
        ))}
      </div>
      <span className="text-[10px] text-slate-300 shrink-0">
        {msg.durationSeconds ? `${msg.durationSeconds}s` : "voice"}
      </span>
      <audio
        ref={audio}
        src={msg.mediaUrl ?? undefined}
        onEnded={() => setPlaying(false)}
        preload="none"
      />
    </div>
  );
}

export function DirectChatView({
  onBack,
  onHome,
  myCode,
  myName,
  myAvatar,
}: {
  onBack: () => void;
  onHome: () => void;
  myCode: string | null;
  myName: string;
  myAvatar: string | null;
}) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [active, setActive] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  /** Hard limit for a voice note, in seconds. Community + DM only, never AI. */
  const VOICE_MAX_SECONDS = 30;
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<BlobPart[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const scrollDown = useCallback(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, []);

  const loadThreads = useCallback(async () => {
    try {
      const res = await fetch("/api/messages", { cache: "no-store" });
      const data = await res.json();
      if (data.status === "ok") setThreads(data.threads as Thread[]);
    } catch {
      setNotice("Couldn't load your chats.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Async IIFE + cancelled flag: setState only runs after the await, so no
    // synchronous cascading render on mount.
    let cancelled = false;
    const run = async () => {
      try {
        const res = await fetch("/api/messages", { cache: "no-store" });
        const data = await res.json();
        if (!cancelled && data.status === "ok") setThreads(data.threads as Thread[]);
      } catch {
        if (!cancelled) setNotice("Couldn't load your chats.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  const openThread = useCallback(async (thread: Thread) => {
    setActive(thread);
    setMessages([]);
    setLoading(true);
    try {
      const res = await fetch(`/api/messages?thread=${encodeURIComponent(thread.id)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (data.status === "ok") setMessages(data.messages as Msg[]);
    } catch {
      setNotice("Couldn't open that chat.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (messages.length) scrollDown();
  }, [messages.length, scrollDown]);

  /* --------------------------------- Search -------------------------------- */

  useEffect(() => {
    const q = search.trim();
    let cancelled = false;
    const t = setTimeout(() => {
      if (q.length < 2) {
        setResults([]);
        setSearching(false);
        return;
      }
      setSearching(true);
      void (async () => {
        try {
          const res = await fetch(`/api/users?q=${encodeURIComponent(q)}`, { cache: "no-store" });
          const data = await res.json();
          if (!cancelled && data.status === "ok") setResults(data.results as Person[]);
        } catch {
          if (!cancelled) setResults([]);
        } finally {
          if (!cancelled) setSearching(false);
        }
      })();
    }, q.length < 2 ? 0 : 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [search]);

  async function startChat(person: Person) {
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "open", userCode: person.userCode }),
      });
      const data = await res.json();
      if (data.status !== "ok") {
        setNotice(data.message ?? "Couldn't start that chat.");
        return;
      }
      setSearch("");
      setResults([]);
      await loadThreads();
      await openThread({
        id: data.thread.id,
        other: data.other as Person,
        lastMessage: null,
        lastKind: null,
        lastAt: null,
        unread: 0,
      });
    } catch {
      setNotice("Couldn't start that chat.");
    }
  }

  /* --------------------------------- Sending ------------------------------- */

  async function post(kind: "text" | "image" | "voice", body: string, media?: {
    url: string;
    seconds?: number;
  }) {
    if (!active) return;
    setSending(true);
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: active.id,
          kind,
          body,
          mediaUrl: media?.url ?? null,
          durationSeconds: media?.seconds ?? null,
        }),
      });
      const data = await res.json();
      if (data.status === "ok") {
        setMessages((prev) => [...prev, data.message as Msg]);
        void loadThreads();
      } else {
        setNotice(data.message ?? "Message not sent.");
      }
    } catch {
      setNotice("Message not sent — check your connection.");
    } finally {
      setSending(false);
    }
  }

  async function sendText(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setDraft("");
    await post("text", text);
  }

  /** Send a voice note through our own upload route. */
  async function uploadAndSendVoice(blob: Blob, seconds: number) {
    setSending(true);
    try {
      const name = `voice-${Date.now()}.${blob.type.includes("mp4") ? "m4a" : "webm"}`;
      const result = await uploadFile(blob, "voice", name);
      setSending(false);
      if (!result.ok || !result.url) {
        setNotice(result.message ?? "Voice note failed to upload.");
        return;
      }
      await post("voice", "", { url: result.url, seconds });
    } catch {
      setNotice("Voice note failed to upload.");
    } finally {
      setSending(false);
    }
  }

  async function startRecording() {
    if (recording) return;
    setNotice(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setNotice("This browser can't record audio. Voice notes need Chrome, Safari or Edge on HTTPS.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      recorder.current = mr;
      chunks.current = [];

      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunks.current, { type: mr.mimeType || "audio/webm" });
        stream.getTracks().forEach((t) => t.stop());
        const seconds = Math.min(recordSeconds, VOICE_MAX_SECONDS);
        setRecording(false);
        setRecordSeconds(0);
        if (timer.current) clearInterval(timer.current);
        timer.current = null;
        if (blob.size > 1200) void uploadAndSendVoice(blob, seconds);
        else setNotice("That recording was too short to send.");
      };

      mr.start();
      setRecording(true);
      setRecordSeconds(0);
      // Voice notes are hard-capped at 30 seconds: the recorder stops itself,
      // so a long ramble can never upload.
      timer.current = setInterval(() => {
        setRecordSeconds((s) => {
          const next = s + 1;
          if (next >= VOICE_MAX_SECONDS) {
            if (timer.current) clearInterval(timer.current);
            timer.current = null;
            if (recorder.current) {
              recorder.current.stop();
              recorder.current = null;
            }
          }
          return next;
        });
      }, 1000);
    } catch {
      setNotice("Microphone permission was refused.");
    }
  }

  function stopRecording() {
    recorder.current?.stop();
    recorder.current = null;
  }

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
      recorder.current?.stream.getTracks().forEach((t) => t.stop());
    },
    []
  );

  /* --------------------------------- Render -------------------------------- */

  const me: Person = {
    id: -1,
    fullName: myName,
    username: myName,
    userCode: myCode ?? "",
    avatarUrl: myAvatar,
  };

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden bg-[var(--sf-shell)]">
      {/* Header — back to the community list, and a straight home button. */}
      <div className="shrink-0 flex items-center gap-2 px-3 py-2 border-b border-blue-400/15 bg-[var(--sf-panel)]">
        <button
          type="button"
          onClick={() => (active ? setActive(null) : onBack())}
          className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-slate-200 cursor-pointer"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-extrabold text-white truncate">
            {active ? active.other.fullName : "Direct Chat"}
          </p>
          <p className="text-[10px] text-slate-400 truncate">
            {active
              ? `${active.other.username} · ${active.other.userCode}`
              : myCode
                ? `Your code: ${myCode}`
                : "Find people by their user code"}
          </p>
        </div>
        <button
          type="button"
          onClick={onHome}
          className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-slate-200 cursor-pointer"
          aria-label="Back home"
          title="Back to home"
        >
          <Home className="w-4 h-4" />
        </button>
      </div>

      {notice && (
        <div className="shrink-0 px-3 py-1.5 text-[10px] text-amber-300 bg-amber-400/10">
          {notice}
        </div>
      )}

      {/* ------------------------------ Thread list ------------------------- */}
      {!active && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 space-y-2">
          <div className="flex items-center gap-2 rounded-2xl bg-[var(--sf-panel)] border border-white/10 px-3 py-2">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search a user code, e.g. SCR-7K4P2M"
              className="flex-1 bg-transparent text-[12px] text-white placeholder:text-slate-500 focus:outline-none"
            />
            {searching && <Loader2 className="w-3 h-3 animate-spin text-cyan-300" />}
          </div>

          {results.length > 0 && (
            <div className="space-y-1.5">
              {results.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void startChat(p)}
                  className="w-full flex items-center gap-2.5 rounded-2xl bg-[var(--sf-panel)] border border-cyan-400/20 px-3 py-2 text-left cursor-pointer"
                >
                  <Avatar person={p} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-bold text-white truncate">{p.fullName}</p>
                    <p className="text-[10px] text-cyan-300">{p.userCode}</p>
                  </div>
                  <UserPlus className="w-4 h-4 text-cyan-300 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {loading && threads.length === 0 ? (
            <div className="flex items-center justify-center py-8 text-cyan-300">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : threads.length === 0 ? (
            <div className="rounded-2xl bg-[var(--sf-panel)] border border-white/10 p-4 text-center space-y-1.5">
              <Hash className="w-5 h-5 text-cyan-300 mx-auto" />
              <p className="text-[12px] font-bold text-white">No private chats yet</p>
              <p className="text-[10.5px] text-slate-400 leading-snug">
                Share your code {myCode ? <span className="text-cyan-300 font-bold">{myCode}</span> : null} and
                paste a friend&apos;s code above to start talking.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {threads.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void openThread(t)}
                  className="w-full flex items-center gap-2.5 rounded-2xl bg-[var(--sf-panel)] border border-white/10 px-3 py-2.5 text-left cursor-pointer"
                >
                  <Avatar person={t.other} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-bold text-white truncate">{t.other.fullName}</p>
                    <p className="text-[10.5px] text-slate-400 truncate">
                      {t.lastMessage ?? "Say hello"}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[9px] text-slate-500">
                      {t.lastAt ? clock(t.lastAt) : ""}
                    </p>
                    {t.unread > 0 && (
                      <span className="inline-flex mt-0.5 px-1.5 rounded-full bg-cyan-400 text-[var(--sf-shell)] text-[9px] font-extrabold">
                        {t.unread}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* -------------------------------- Thread ---------------------------- */}
      {active && (
        <>
          {/* The same live picture the community room shows — a co-watch in a DM. */}
          <WatchTogether compact />
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 space-y-2">
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
                <div className="max-w-[80%]">
                  <div
                    className={`rounded-2xl px-3 py-2 text-[12px] leading-relaxed ${
                      m.mine
                        ? "bg-gradient-to-br from-indigo-600 to-cyan-600 text-white"
                        : "bg-[var(--sf-raise)] text-slate-100 border border-white/10"
                    }`}
                  >
                    {m.kind === "voice" ? (
                      <VoiceBubble msg={m} />
                    ) : m.kind === "image" && m.mediaUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.mediaUrl} alt="Shared" className="rounded-xl max-w-[220px]" />
                    ) : (
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    )}
                  </div>
                  <div
                    className={`mt-0.5 flex items-center gap-1 text-[9px] text-slate-500 ${
                      m.mine ? "justify-end" : "justify-start"
                    }`}
                  >
                    {clock(m.createdAt)}
                    {m.mine && <CheckCheck className="w-3 h-3 text-cyan-400" />}
                  </div>
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {/* Composer — shrink-0 sibling, so it cannot be pushed off-screen. */}
          <form
            onSubmit={sendText}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 border-t border-blue-400/20 bg-[var(--sf-panel)]/95 backdrop-blur pb-[max(0.5rem,env(safe-area-inset-bottom))]"
          >
            {recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="h-9 px-3 rounded-full bg-rose-600 text-white flex items-center gap-1.5 text-[11px] font-bold shrink-0 cursor-pointer"
                aria-label="Stop recording"
              >
                <Square className="w-3 h-3" />
                {/* Counts up to 00:30 and stops itself — the note is capped. */}
                {String(Math.floor(recordSeconds / 60)).padStart(2, "0")}:
                {String(recordSeconds % 60).padStart(2, "0")}
                <span className="opacity-60">/ 00:30</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startRecording()}
                className="w-9 h-9 rounded-full bg-[var(--sf-raise)] border border-white/10 flex items-center justify-center text-cyan-300 shrink-0 cursor-pointer"
                aria-label="Record voice note"
                title="Tap to record a voice note (30 seconds max)"
              >
                <Mic className="w-4 h-4" />
              </button>
            )}

            <textarea
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, 2000))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void post("text", draft.trim());
                  setDraft("");
                }
              }}
              placeholder={`Message ${active.other.username}…`}
              className="flex-1 resize-none max-h-24 bg-[var(--sf-raise)] border border-white/10 rounded-2xl px-3 py-2 text-[12.5px] text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
            />

            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="w-9 h-9 rounded-full bg-gradient-to-tr from-indigo-600 via-purple-500 to-cyan-400 flex items-center justify-center text-white disabled:opacity-40 shrink-0 cursor-pointer"
              aria-label="Send message"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        </>
      )}

      {/* keeps `me` referenced for avatar fallbacks without a second request */}
      <span className="sr-only">{me.userCode}</span>
    </div>
  );
}
