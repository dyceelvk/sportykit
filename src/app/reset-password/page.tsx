"use client";

import { useEffect, useState } from "react";
import { SportykitLogo } from "@/components/SportykitGraphics";

/**
 * Landing page for the Supabase recovery link.
 *
 * Supabase hands the session back in the URL fragment, which never reaches the
 * server — so the token is read here in the browser and exchanged for a new
 * password over `/api/auth/reset`.
 */
export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);

    // Supabase reports a used, expired or wrong-domain link in the fragment. Say
    // that plainly instead of showing a form that could never work.
    const hashError = hash.get("error_description") || hash.get("error");
    const queryError = query.get("error_description") || query.get("error");
    if (hashError || queryError) {
      setError(
        "That link has already been used, has expired, or was opened on the wrong address. Put your email in below and I will send a fresh one."
      );
      return;
    }

    const access = hash.get("access_token");
    if (access) {
      setToken(access);
      return;
    }
    setError(
      "This link is missing its token — it was probably already used once. Put your email in below and I will send a fresh one."
    );
  }, []);

  /**
   * Ask for a new mail without leaving the page. The old link is dead the moment
   * a new one is issued, so the newest mail is the only one worth opening.
   */
  async function resend() {
    setResending(true);
    setResent(false);
    try {
      const res = await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_reset", email }),
      });
      const data = (await res.json()) as { status?: string };
      if (data.status === "ok") setResent(true);
      else setError("We could not send that. Try again in a minute.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setResending(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (password.length < 6) return setError("Password must be at least 6 characters.");
    if (password !== confirm) return setError("Those two passwords do not match.");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken: token, password }),
      });
      const data = await res.json();
      if (data.status === "ok") {
        setDone(true);
        setMessage(data.message);
      } else setError(data.message ?? "Something went wrong. Try the link again.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-5 py-10 bg-[var(--sf-shell)]">
      <div className="w-full max-w-sm rounded-3xl scraypr-glass-card p-6 border border-cyan-400/30">
        <div className="flex flex-col items-center text-center">
          <SportykitLogo size={56} />
          <h1 className="mt-3 text-xl font-extrabold text-white">Choose a new password</h1>
          <p className="mt-1 text-xs text-slate-300">
            Pick something only you know. Your old password stops working immediately.
          </p>
        </div>

        {done ? (
          <div className="mt-5 space-y-3">
            <p className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 text-xs text-emerald-200">
              {message}
            </p>
            <a
              href="/"
              className="block text-center py-3 rounded-2xl text-sm font-bold text-white scraypr-btn-gradient"
            >
              Go to Sportykit
            </a>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-3">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password"
              className="w-full px-3.5 py-3 rounded-xl scraypr-input text-sm text-white placeholder:text-slate-400 focus:outline-none"
            />
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Repeat new password"
              className="w-full px-3.5 py-3 rounded-xl scraypr-input text-sm text-white placeholder:text-slate-400 focus:outline-none"
            />
            {error && <p className="text-xs text-rose-300">{error}</p>}
            {!token && (
              <div className="space-y-2 rounded-2xl border border-white/10 bg-black/20 p-3">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Your email address"
                  className="w-full px-3 py-2.5 rounded-xl scraypr-input text-xs text-white placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void resend()}
                  disabled={resending || !email.includes("@")}
                  className="w-full py-2.5 rounded-xl text-xs font-bold text-white border border-cyan-400/40 bg-cyan-400/10 disabled:opacity-50 cursor-pointer"
                >
                  {resending ? "Sending…" : "Send me a fresh link"}
                </button>
                {resent && (
                  <p className="text-[11px] text-emerald-300">
                    If that address has an account, a new link is on its way. The newest mail wins — the
                    older one will not work.
                  </p>
                )}
              </div>
            )}
            <button
              type="submit"
              disabled={loading || !token}
              className="w-full py-3 rounded-2xl text-sm font-bold text-white scraypr-btn-gradient disabled:opacity-60 cursor-pointer"
            >
              {loading ? "Saving..." : "Save new password"}
            </button>
            <p className="text-center text-[11px] text-slate-400">
              Trouble? Write to support@rielincos.com
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
