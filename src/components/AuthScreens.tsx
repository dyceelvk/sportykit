"use client";

import React, { useState } from "react";
import { installTarget, isInstalledApp } from "@/lib/download-app";
import { Turnstile, TURNSTILE_SITE_KEY } from "./Turnstile";
import {
  ArrowLeft,
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Activity,
  Send,
  Download,
  Share2,
  Gift,
} from "lucide-react";
import { EXTERNAL_LINK_PROPS, TELEGRAM_CHANNEL_URL } from "@/lib/community";
import { SportykitLogo } from "./SportykitGraphics";

export type ScreenId =
  | "splash"
  | "signup"
  | "login"
  | "aipicks"
  | "home"
  | "analysis"
  | "fixtures"
  | "chat"
  | "insights"
  | "leagues"
  | "booking"
  | "account"
  | "explore"
  | "messages"
  | "admin"
  | "settings";


export function SplashScreen({
  onNavigate,
  onInstall,
}: {
  onNavigate: (screen: ScreenId) => void;
  /** The shell's one install handler: prompt on Android, Add to Home Screen on iOS. */
  onInstall?: () => void;
}) {
  // Inside the installed Android app there is nothing to install: the card is
  // for browsers only. The WebView reports itself through its user agent.
  const [installed, setInstalled] = React.useState(false);
  /**
   * The card used to read "Get the Android app · APK" on every device, which is
   * a nonsense offer on an iPhone: it sent people to a file iOS cannot open.
   * Now it names what this device can actually do.
   */
  const [offer, setOffer] = React.useState({
    title: "Install the app",
    hint: "Opens full-screen from your browser",
    cta: "Install",
  });
  const [iosOffer, setIosOffer] = React.useState(false);
  React.useEffect(() => {
    setInstalled(isInstalledApp());
    const target = installTarget();
    setIosOffer(target === "ios");
    setOffer(
      target === "ios"
        ? { title: "Get the app", hint: "iPhone · Add to Home Screen", cta: "Get app" }
        : target === "android"
          ? { title: "Get the app", hint: "Android · APK, latest build", cta: "Get app" }
          : { title: "Get the app", hint: "Android APK · iPhone home screen", cta: "Get app" }
    );
  }, []);
  return (
    <div className="relative flex flex-col justify-between min-h-[720px] h-full px-6 py-8 overflow-hidden bg-gradient-to-b from-[var(--sf-shell)] via-[var(--sf-panel)] to-[var(--sf-panel)]">
      {/* One accent wash behind the mark — the navy and violet glows this screen
          was built with belong to the old palette and read as a different app. */}
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full bg-[var(--sf-accent)]/[0.07] blur-3xl" />

      {/* Top Brand Header */}
      <div className="relative z-10 flex flex-col items-center text-center pt-4">
        <SportykitLogo size={76} />
        <h1 className="mt-3 text-4xl font-extrabold tracking-tight text-white">
          Sportykit
        </h1>
        <h2 className="mt-3 text-xl font-bold text-slate-100">
          Welcome to Sportykit
        </h2>
        <p className="mt-1.5 text-sm font-medium text-cyan-300/90 tracking-wide">
          Predict • Win • Enjoy
        </p>

        {/* The bonus is the reason to press the button, so it sits next to the
            button — not two screens deep in a settings list. */}
        <div className="mt-4 flex items-center gap-2 rounded-full border border-[var(--sf-accent)]/35 bg-[var(--sf-accent)]/[0.09] px-4 py-2">
          <Gift className="w-4 h-4 text-[var(--sf-accent)]" />
          <span className="text-[13px] font-semibold text-white">
            Sign up and get <span className="text-[var(--sf-accent)]">100 coins</span> free
          </span>
        </div>
        <p className="mt-2 text-[11.5px] leading-snug text-slate-400">
          Invite a friend and earn 2,000 coins when they join — keep your points and
          use them on bets.
        </p>
      </div>

      {/* Center Stadium & Football Hero Visual */}
      <div className="relative z-10 my-5 rounded-3xl overflow-hidden border border-[var(--sf-line)] group">
        <div className="relative h-60 w-full">
          <img
            src="/media/scraypr/stadium-hero.jpg"
            alt="Sportykit Stadium and Football"
            className="w-full h-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[var(--sf-shell)] via-transparent to-[var(--sf-shell)]/40" />
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between px-3 py-1.5 rounded-xl bg-[var(--sf-panel)]/80 backdrop-blur-md border border-white/10 text-xs text-slate-200">
            <span className="flex items-center gap-1.5 font-medium text-[var(--sf-accent)]">
              <Activity className="w-3.5 h-3.5" /> Match Probabilities
            </span>
            <span className="text-slate-300">6 Major Leagues</span>
          </div>
        </div>
      </div>

      {/* Bottom CTA Actions */}
      <div className="relative z-10 space-y-3.5 pb-2">
        <button
          type="button"
          onClick={() => onNavigate("signup")}
          className="w-full py-3.5 rounded-2xl font-bold text-base text-white scraypr-btn-gradient transition-all active:scale-[0.99] cursor-pointer"
        >
          Get Started
        </button>

        <button
          type="button"
          onClick={() => onNavigate("login")}
          className="w-full py-3.5 rounded-2xl font-semibold text-base text-slate-100 bg-[var(--sf-panel)]/90 hover:bg-[var(--sf-raise)] border border-blue-400/25 transition-all cursor-pointer"
        >
          Sign In
        </button>

        {/* The install belongs on the first screen, not buried two taps deep in
            Settings: it is the biggest thing a phone user can do with Sportykit. */}
        <button
          type="button"
          onClick={() => {
            if (onInstall) return onInstall();
            window.location.assign("/download");
          }}
          hidden={installed}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl bg-[var(--sf-panel)]/90 border border-[var(--sf-line2)] hover:border-[var(--sf-accent-line)] transition-colors cursor-pointer"
        >
          <span className="grid place-items-center w-9 h-9 rounded-xl bg-[var(--sf-accent-wash)]">
            <img src="/sportykit-logo.svg" alt="" width={22} height={22} className="w-[22px] h-[22px]" />
          </span>
          <span className="flex-1 min-w-0 text-left">
            <span className="block text-[13px] font-bold text-[var(--sf-ink)]">{offer.title}</span>
            <span className="block text-[10.5px] text-[var(--sf-quiet)]">{offer.hint}</span>
          </span>
          {iosOffer ? (
            <Share2 className="w-4 h-4 text-[var(--sf-accent)]" />
          ) : (
            <Download className="w-4 h-4 text-[var(--sf-accent)]" />
          )}
        </button>

        <div className="pt-1 flex flex-col items-center gap-2">
          <p className="text-[11px] text-slate-400 text-center leading-relaxed">
            Sign in to build slips, save predictions and generate booking codes.
          </p>
          <a
            href={TELEGRAM_CHANNEL_URL}
            {...EXTERNAL_LINK_PROPS}
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-sky-300 hover:text-sky-200"
          >
            <Send className="w-3.5 h-3.5" /> Match updates on Telegram
          </a>
          <div className="flex items-center justify-center gap-2 pt-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--sf-accent)]" />
            <span className="w-2 h-2 rounded-full bg-[var(--sf-line2)]" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function SignUpScreen({
  onNavigate,
  onAuthSuccess,
}: {
  onNavigate: (screen: ScreenId) => void;
  onAuthSuccess: (user: { fullName: string; username: string; email: string }) => void;
}) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Cloudflare Turnstile: a token proves a real browser filled this in.
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  // Bumped after a refusal so the widget re-challenges instead of leaving the
  // form stuck on a token the server has already burnt.
  const [captchaRound, setCaptchaRound] = useState(0);
  const onCaptcha = React.useCallback((token: string | null) => setCaptcha(token), []);
  const onCaptchaStatus = React.useCallback(
    (status: string) => setCaptchaFailed(status === "failed"),
    []
  );
  // Hold the button until the browser check finishes, so nobody spends a
  // password on a request the server is about to refuse.
  const captchaPending = Boolean(TURNSTILE_SITE_KEY) && !captcha && !captchaFailed;

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!fullName.trim()) {
      setError("Please enter your full name.");
      return;
    }
    if (!email.includes("@") || !email.includes(".")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match. Please verify.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "signup",
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          turnstileToken: captcha,
        }),
      });
      const data = await res.json();
      if (data.status === "ok" && data.user) {
        onAuthSuccess(data.user);
      } else if (data.code === "challenge_required") {
        setError(data.message ?? "Please complete the verification and try again.");
        setCaptcha(null);
        setCaptchaRound((round) => round + 1);
      } else if (data.code === "email_taken") {
        setError("That email is already registered. Switching you to sign in…");
        setTimeout(() => onNavigate("login"), 1400);
      } else {
        setError(data.message || "Could not create account.");
      }
    } catch {
      setError("Network error while creating account.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col justify-between min-h-[720px] h-full px-6 py-7 bg-gradient-to-b from-[var(--sf-shell)] via-[var(--sf-panel)] to-[var(--sf-shell)]">
      <div>
        {/* Back button */}
        <div className="flex items-center justify-between mb-5">
          <button
            type="button"
            onClick={() => onNavigate("splash")}
            className="w-10 h-10 rounded-xl scraypr-glass-pill flex items-center justify-center text-slate-200 hover:text-white cursor-pointer"
            aria-label="Back to Splash"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <SportykitLogo size={32} showWordmark wordmarkSize="sm" />
        </div>

        <h1 className="text-3xl font-extrabold text-white tracking-tight">
          Create Account
        </h1>
        <p className="mt-1.5 text-sm text-slate-300/90">
          Join Sportykit and start predicting
        </p>

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-red-500/15 border border-red-400/40 flex items-center gap-2.5 text-xs text-red-200">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSignUp} className="mt-6 space-y-3.5">
          <label className="flex items-center gap-3 px-4 py-3.5 rounded-2xl scraypr-input">
            <User className="w-5 h-5 text-slate-400 shrink-0" />
            <input
              type="text"
              placeholder="Full Name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-3 px-4 py-3.5 rounded-2xl scraypr-input">
            <User className="w-5 h-5 text-slate-400 shrink-0" />
            <input
              type="email"
              autoComplete="email"
              aria-label="Email address"
              placeholder="Email Address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-3 px-4 py-3.5 rounded-2xl scraypr-input">
            <Lock className="w-5 h-5 text-slate-400 shrink-0" />
            <input
              type={showPassword ? "text" : "password"}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="text-slate-400 hover:text-slate-200 cursor-pointer"
              aria-label="Toggle password visibility"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </label>

          <label className="flex items-center gap-3 px-4 py-3.5 rounded-2xl scraypr-input">
            <Lock className="w-5 h-5 text-slate-400 shrink-0" />
            <input
              type={showPassword ? "text" : "password"}
              placeholder="Confirm Password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
            />
          </label>

          <Turnstile
            key={captchaRound}
            siteKey={TURNSTILE_SITE_KEY}
            onToken={onCaptcha}
            onStatus={onCaptchaStatus}
          />

          <button
            type="submit"
            disabled={loading || captchaPending}
            className="w-full mt-2 py-3.5 rounded-2xl font-bold text-base text-white scraypr-btn-gradient transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
          >
            {loading ? "Creating Account..." : captchaPending ? "Verify you are human to continue" : "Sign Up"}
          </button>

          {/* Consent, in the words a person can actually read before tapping. */}
          <p className="pt-1 text-center text-[11px] leading-relaxed text-slate-400">
            By pressing Sign Up you accept our{" "}
            <a href="/terms" target="_blank" rel="noreferrer" className="font-semibold text-purple-300 underline underline-offset-2">
              Terms of Service
            </a>{" "}
            and our{" "}
            <a href="/privacy" target="_blank" rel="noreferrer" className="font-semibold text-purple-300 underline underline-offset-2">
              Privacy Policy
            </a>
            .{" "}
            <a href="https://rielincos.com" target="_blank" rel="noreferrer" className="font-semibold text-cyan-300 underline underline-offset-2">
              Read about RielOS
            </a>
            , the console behind Sportykit.
          </p>
        </form>

      </div>

      <p className="mt-6 text-center text-xs text-slate-300">
        Already have an account?{" "}
        <button
          type="button"
          onClick={() => onNavigate("login")}
          className="font-bold text-purple-400 hover:text-cyan-300 underline underline-offset-4 cursor-pointer"
        >
          Log In
        </button>
      </p>
    </div>
  );
}

export function LoginScreen({
  onNavigate,
  onAuthSuccess,
}: {
  onNavigate: (screen: ScreenId) => void;
  onAuthSuccess: (user: { fullName: string; username: string; email: string }) => void;
}) {
  /**
   * One box for all three ways in: the email you signed up with, the username
   * the app gave you, or your SCR code. People memorise whichever they use most,
   * and being asked for an email they never think about is how accounts get
   * stranded. The recovery modal still needs a real address, so that keeps its
   * own field.
   */
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetNote, setResetNote] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  /**
   * Ask the server to send a Supabase recovery mail. The modal used to say
   * "sent" whether or not anything was sent; now the wording comes from the
   * server, so an unconfigured mailer is admitted instead of faked.
   */
  async function requestReset() {
    if (!email.includes("@")) {
      setResetNote("Enter the email address you signed up with.");
      return;
    }
    setResetBusy(true);
    setResetNote(null);
    try {
      const res = await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_reset", email: email.trim() }),
      });
      const data = await res.json();
      setResetNote(data.message ?? null);
      setResetSent(Boolean(data.delivered) || Boolean(data.message));
    } catch {
      setResetNote("Network error. Please try again.");
    } finally {
      setResetBusy(false);
    }
  }

  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  const [captchaRound, setCaptchaRound] = useState(0);
  const onCaptcha = React.useCallback((token: string | null) => setCaptcha(token), []);
  const onCaptchaStatus = React.useCallback(
    (status: string) => setCaptchaFailed(status === "failed"),
    []
  );
  const captchaPending = Boolean(TURNSTILE_SITE_KEY) && !captcha && !captchaFailed;

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!identifier.trim()) {
      setError("Enter your email, username or SCR code.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          identifier: identifier.trim(),
          password,
          turnstileToken: captcha,
        }),
      });
      const data = await res.json();
      if (data.status === "ok" && data.user) {
        onAuthSuccess(data.user);
      } else if (data.code === "challenge_required") {
        setError(data.message ?? "Please complete the verification and try again.");
        setCaptcha(null);
        setCaptchaRound((round) => round + 1);
      } else if (data.code === "no_account") {
        setError("No account matches that email, username or SCR code. Create one below.");
      } else {
        setError(data.message || "Invalid credentials.");
      }
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex flex-col justify-between min-h-[720px] h-full px-6 py-7 bg-gradient-to-b from-[var(--sf-shell)] via-[var(--sf-panel)] to-[var(--sf-shell)]">
      <div>
        <div className="flex flex-col items-center text-center pt-2">
          <SportykitLogo size={68} />
          <h1 className="mt-2.5 text-3xl font-extrabold text-white tracking-tight">
            Sportykit
          </h1>
          <h2 className="mt-3 text-xl font-bold text-white">Welcome Back!</h2>
          <p className="mt-1 text-sm text-slate-300/90">Login to continue</p>
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-red-500/15 border border-red-400/40 flex items-center gap-2.5 text-xs text-red-200">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="mt-6 space-y-3.5">
          <label className="flex items-center gap-3 px-4 py-3.5 rounded-2xl scraypr-input">
            <User className="w-5 h-5 text-slate-400 shrink-0" />
            <input
              type="text"
              inputMode="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              aria-label="Email, username or SCR code"
              placeholder="Email, username or SCR code"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="w-full bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-3 px-4 py-3.5 rounded-2xl scraypr-input">
            <Lock className="w-5 h-5 text-slate-400 shrink-0" />
            <input
              type={showPassword ? "text" : "password"}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="text-slate-400 hover:text-slate-200 cursor-pointer"
              aria-label="Toggle password visibility"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </label>

          <Turnstile
            key={captchaRound}
            siteKey={TURNSTILE_SITE_KEY}
            onToken={onCaptcha}
            onStatus={onCaptchaStatus}
          />

          <button
            type="submit"
            disabled={loading || captchaPending}
            className="w-full mt-2 py-3.5 rounded-2xl font-bold text-base text-white scraypr-btn-gradient transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
          >
            {loading ? "Signing In..." : captchaPending ? "Verify you are human to continue" : "Log In"}
          </button>
        </form>

        <div className="mt-3.5 text-center">
          <button
            type="button"
            onClick={() => {
              setResetSent(false);
              setForgotModalOpen(true);
            }}
            className="text-xs font-semibold text-purple-400 hover:text-purple-300 cursor-pointer"
          >
            Forgot Password?
          </button>
        </div>

        {/* Divider */}
      </div>

      <p className="mt-6 text-center text-xs text-slate-300">
        Don&apos;t have an account?{" "}
        <button
          type="button"
          onClick={() => onNavigate("signup")}
          className="font-bold text-purple-400 hover:text-cyan-300 underline underline-offset-4 cursor-pointer"
        >
          Sign Up
        </button>
      </p>

      {/* Forgot Password Modal */}
      {forgotModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl scraypr-glass-card p-6 border border-cyan-400/30">
            <h3 className="text-lg font-bold text-white">Reset Your Password</h3>
            <p className="mt-1 text-xs text-slate-300">
              Enter your registered Sportykit email address to receive a password recovery link.
            </p>
            {resetSent ? (
              <div className="mt-4 p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-start gap-2.5 text-xs text-emerald-200">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>
                  {resetNote ?? "Recovery link sent."} Check <strong>{email}</strong> and the spam
                  folder.
                </span>
              </div>
            ) : (
              <div className="mt-4">
                <label className="flex items-center gap-3 px-3.5 py-3 rounded-xl scraypr-input">
                  <Mail className="w-4 h-4 text-slate-400" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-transparent text-xs text-white focus:outline-none"
                  />
                </label>
              </div>
            )}
            {!resetSent && resetNote && (
              <p className="mt-3 text-[11px] leading-relaxed text-amber-200/90">{resetNote}</p>
            )}
            <div className="mt-5 flex items-center gap-2.5">
              {!resetSent && (
                <button
                  type="button"
                  onClick={requestReset}
                  disabled={resetBusy}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white scraypr-btn-gradient cursor-pointer disabled:opacity-60"
                >
                  {resetBusy ? "Sending..." : "Send Recovery Link"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setForgotModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-semibold text-slate-200 bg-slate-800/80 hover:bg-slate-700 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
