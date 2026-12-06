"use client";

import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  Crown,
  Home,
  Calendar,
  MessageSquare,
  User as UserIcon,
  ArrowUpRight,
  CheckCircle2,
  Ticket,
  Compass,
  Coins,
  Bot,
  Target,
} from "lucide-react";
import { BottomNav, Sidebar, TopBar } from "./ob/AppShell";
import { SportykitLogo } from "./SportykitGraphics";
import { TypingMotto } from "./TypingMotto";
import { InstallBanner } from "./InstallBanner";
import { AddToHomeSheet } from "./AddToHomeSheet";
import { InstallSheet } from "./InstallSheet";
import { installTarget } from "@/lib/download-app";
import { INITIAL_CHAT_CONVERSATIONS, INITIAL_CHAT_MESSAGES } from "@/lib/chat-seed";
import { FixturesProvider, useFixtures } from "@/lib/use-fixtures";
import type { Fixture } from "@/lib/football/types";
import { kickoffTime } from "@/lib/football/client";
import { bookableLeg, topOutcome } from "@/lib/football/slip";
import { pushNotices, useNotices, markAllNoticesRead, clearNotices } from "@/lib/use-notifications";
import { rememberMatches } from "@/lib/saved-snapshots";
import { PICK_STAKE_POINTS } from "@/lib/predictions";

/** Screens that render their own scrolling region — the shell must not scroll them. */
const SCREENS_THAT_SCROLL_THEMSELVES = new Set(["chat", "messages", "explore", "admin"]);

/* How long someone uses the app before we ask for anything.
 *   · the "how is Sportykit treating you?" question — one minute in,
 *   · the support / contribution ask — two minutes in, unless they already gave.
 * Both count real seconds in the session, not wall-clock since sign-up: a page
 * left open in a background tab should not trigger either. */
/**
 * The popup schedule lives on the server (`/api/popups`, `lib/popups.ts`): ten
 * seconds after sign-in for the contribution card, and the three escalating
 * "how do you feel" asks. These are the only numbers the client owns — how often
 * to ask the server, and how long an hour is.
 */
const POPUP_FIRST_ASK_MS = 10_500;
const POPUP_POLL_MS = 60_000;
const HOUR_SECONDS = 3600;
const KWOV_SECONDS = 1800;
const LIVE_WATCH_SECONDS = 60;
const CHAT_SECONDS = 120;
import { track, useTracking } from "@/lib/use-tracking";
import {
  ScreenId,
  SplashScreen,
  SignUpScreen,
  LoginScreen,
} from "./AuthScreens";
import { MatchAnalysisView } from "./MatchAnalysisView";
import { ChatView, ChatConversation, ChatMessage } from "./ChatView";
import { DirectChatView } from "./DirectChatView";
import { ExploreView } from "./ExploreView";
import { KwovView } from "./KwovView";
import { AIChatView } from "./AIChatView";
import { downloadApp, armInstallPrompt } from "@/lib/download-app";
import {
  AccountView,
  SettingsView,
  UserProfile,
  UserPredictionItem,
} from "./AccountAndSettingsViews";
import { AIPicksView } from "./AIPicksView";
import { FixturesScreen, type DayTab, type FixtureMode } from "./FixturesScreen";
import { SupportPopup, ThankYouPopup } from "./SupportPopup";
import { SurveyPopup } from "./SurveyPopup";
import { usePoints, formatPoints } from "@/lib/use-points";
import { AdminView } from "./AdminView";
import { BookingSlipView } from "./BookingSlipView";
import { useBookingSlip } from "@/lib/use-booking-slip";

/** Screen → address-bar path. Screens without a path keep their internal state. */
const SCREEN_PATHS: Partial<Record<ScreenId, string>> = {
  // Sportykit opens on the fixtures board: what is on, when, at what price.
  fixtures: "/",
  aipicks: "/picks",
  booking: "/board",
  chat: "/chat",
  account: "/account",
  explore: "/kwov",
};


function SportykitAppInner({ initialScreen }: { initialScreen?: ScreenId }) {
  // Default to "home" so the user lands directly on the rich Home Dashboard, with 1-click access to Splash/SignUp/Login & all 11 screens
  /**
   * Auth gate. `authState` starts as "checking" so we never flash the welcome /
   * sign-up screens at a user who is already signed in — that flash was the
   * "why am I seeing sign up again" bug.
   */
  const [authState, setAuthState] = useState<"checking" | "signed_in" | "signed_out">(
    "checking"
  );
  const [authError, setAuthError] = useState<string | null>(null);
  /** Operator flag — unlocks the stream-server console on Account. */
  const [isAdmin, setIsAdmin] = useState(false);
  /** Today's AI allowance (30/day), shown in the chat header. */
  const [aiQuota, setAiQuota] = useState<{
    used: number;
    limit: number;
    remaining: number;
  } | null>(null);

  // Explore is the first tab now, so it is also where a session opens.
  const [activeScreen, setActiveScreen] = useState<ScreenId>(initialScreen ?? "fixtures");

  /**
   * Every main screen gets a real path, so the browser's back button walks
   * Sportykit's own history instead of throwing the user out of the app. These
   * paths are rewritten to "/" in next.config, and the screen state stays the
   * source of truth — we only mirror it into the address bar.
   */
  useEffect(() => {
    const path = SCREEN_PATHS[activeScreen];
    if (!path) return;
    if (window.location.pathname !== path) window.history.pushState({ screen: activeScreen }, "", path);
  }, [activeScreen]);

  useEffect(() => {
    const onPop = () => {
      const here = window.location.pathname.replace(/\/$/, "") || "/";
      const match = (Object.keys(SCREEN_PATHS) as ScreenId[]).find((id) => SCREEN_PATHS[id] === here);
      setActiveScreen(match ?? "fixtures");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);


  // Booking Slip state lives at the app level so the badge, the slip screen and
  // a match's "Add to slip" action all share one source of truth.
  const bookingSlip = useBookingSlip();
  const { byId, fixtures: liveFixtures, subscribe: subscribeFixtures, activate: activateFixtures } = useFixtures();
  /** What the desktop side panel talks about: a live top-league match, else the next one. */
  const featuredMatch = useMemo(() => {
    const top = liveFixtures.filter((f) => f.league.priority < 100);
    const live = top.find((f) => f.status === "live" || f.status === "halftime");
    if (live) return live;
    // "scheduled" means it has not kicked off, so the earliest one is the next match.
    return top.filter((f) => f.status === "scheduled").sort((a, b) => a.kickoff.localeCompare(b.kickoff))[0] ?? null;
  }, [liveFixtures]);
  const { items: notices, unread: unreadNotices } = useNotices();
  // The match open on the details screen (kept whole, so it still opens after it leaves the board).
  const [selectedFixture, setSelectedFixture] = useState<Fixture | null>(null);
  const [analysisInitialTab, setAnalysisInitialTab] = useState<
    "analysis" | "stats" | "odds"
  >("analysis");

  // Fixtures filters
  const [fixtureDay, setFixtureDay] = useState<DayTab>("today");
  const [fixtureLeagueFilter, setFixtureLeagueFilter] = useState<string>("top");
  const [fixtureSearch, setFixtureSearch] = useState("");
  const [fixtureMode, setFixtureMode] = useState<FixtureMode>("matches");

  // Backend-persisted state
  const [user, setUser] = useState<UserProfile>({
    fullName: "Sportykit User",
    username: "SportykitUser",
    email: "user@scraypr.app",
    membershipTier: "Free Member",
    walletPoints: 2450,
    pushNotifications: true,
    soundAlerts: true,
    darkMode: true,
    language: "English",
  });

  /** Permanent public code, issued server-side on first sign-in. */
  const userProfileCode = user.userCode ?? null;

  const [predictions, setPredictions] = useState<UserPredictionItem[]>([]);
  const [savedMatchIds, setSavedMatchIds] = useState<string[]>([]);
  const [conversations, setConversations] = useState<ChatConversation[]>(
    INITIAL_CHAT_CONVERSATIONS
  );
  const [messages, setMessages] = useState<ChatMessage[]>(
    INITIAL_CHAT_MESSAGES
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showIosInstall, setShowIosInstall] = useState(false);
  /** "Which phone is it for?" — the door every install button goes through. */
  const [showInstallAsk, setShowInstallAsk] = useState(false);
  // Which face of the Chat tab is showing: the Sportykit AI agent (default) or the
  // existing community chat rooms. Both live under the same bottom-nav tab — no
  // screen was removed.
  // Chat opens as a normal messenger: rooms, DMs and the operator's live picture.
  // The AI room is one tap away in the header.
  const [chatMode, setChatMode] = useState<"ai" | "community">("community");
  // The Slip tab hosts both the booking slip and the AI codes — AI Picks is no
  // longer a separate destination in the tab bar.
  const [slipMode, setSlipMode] = useState<"slip" | "ai">("slip");
  // Bumped on every bottom-tab press. Used as a remount key so tapping the tab
  // you are already on takes you back to that tab's root instead of leaving you
  // stranded in a sub-view (wallet, settings, a code detail…).
  const [navNonce, setNavNonce] = useState(0);

  /**
   * `/download` sends iPhones here (`?install=home-screen`) because there is no
   * APK to give them. Open the steps straight away instead of making them hunt
   * for the row in Profile.
   */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("install") !== "home-screen") return;
    setShowIosInstall(true);
    params.delete("install");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, []);

  /**
   * Every "get the app" affordance lands here first: we ask which phone it is
   * for, because guessing handed iPhones an APK and Androids a Safari lesson.
   */
  function handleDownloadApp() {
    setShowInstallAsk(true);
  }

  /** The chooser's "a computer" answer: the browser's own install prompt. */
  async function handleComputerInstall() {
    const outcome = await downloadApp();
    showToast(outcome.message);
    if (outcome.kind === "apk" && outcome.url) window.location.assign(outcome.url);
  }

  // ── Points ────────────────────────────────────────────────────────────────
  // One server-backed balance for the whole app. `award()` names an action; the
  // server decides the amount and enforces the daily cap.
  /** What the profile badge says. Everyone gets the same app; there are no tiers. */
  const planLabel = "Sportykit Member";

  // The support card: shown once, straight after an account is created, and then
  // again a couple of days later if nothing has come of it.
  const [supportOpen, setSupportOpen] = useState(false);
  const [thanksOpen, setThanksOpen] = useState(false);
  const [thanksCode, setThanksCode] = useState<string | null>(null);
  const [thanksId, setThanksId] = useState<number | null>(null);
  const [surveyOpen, setSurveyOpen] = useState(false);
  /** Seconds in this session — a ref, because a re-render every second is rude. */
  const secondsInApp = useRef(0);
  /** An open chat: the task pays when it is closed, not when it is opened. */
  const chatSession = useRef<{ id: string; at: number } | null>(null);
  /** When the current live-match analysis started playing, in ms. */
  const liveSince = useRef<number | null>(null);
  /** Seconds spent reading Kwov this session. */
  const kwovSeconds = useRef(0);
  /** The clock runs before `usePoints` is declared, so it reaches the award
   *  function through a ref instead of a dependency cycle. */
  const awardPointsRef = useRef<((action: string, label?: string) => Promise<unknown>) | null>(null);
  const hourPaid = useRef(false);
  const livePaid = useRef(false);
  const kwovPaid = useRef(false);

  // One clock for the session: the survey asks after a little while, never straight away.
  useEffect(() => {
    if (authState !== "signed_in") return;
    const id = setInterval(() => {
      secondsInApp.current += 5;
      if (activeScreen === "explore") kwovSeconds.current += 5;
      // An hour of real use pays once.
      if (!hourPaid.current && secondsInApp.current >= HOUR_SECONDS) {
        hourPaid.current = true;
        void awardPointsRef.current?.("hour_in_app", "An hour in Sportykit");
      }
      // Half an hour of reading in Kwov pays once.
      if (!kwovPaid.current && kwovSeconds.current >= KWOV_SECONDS) {
        kwovPaid.current = true;
        void awardPointsRef.current?.("kwov_30min", "Half an hour in Kwov");
      }
    }, 5000);
    return () => clearInterval(id);
  }, [authState, activeScreen]);

  /**
   * Contribution state, and the two cards that depend on it:
   *   · a confirmed contribution thanks them on the next visit,
   *   · no contribution after two minutes of real use, and the ask appears.
   *
   * Two minutes, not two days: a person who is still in the app on their first
   * session is exactly who can decide to support it. Asking later meant asking
   * someone who had already stopped opening it.
   */
  const [isContributor, setIsContributor] = useState(false);
  /** We only ask once we know they are *not* already a contributor. */
  const [contributionKnown, setContributionKnown] = useState(false);

  useEffect(() => {
    if (authState !== "signed_in") return;
    let cancelled = false;
    fetch("/api/contributions", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || d?.status !== "ok") return;
        setContributionKnown(true);
        if (d.thanks) {
          setThanksCode(d.thanks.scrCode ?? null);
          setThanksId(Number(d.thanks.id) || null);
          setThanksOpen(true);
        }
        setIsContributor(Boolean(d.contributor));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authState]);

  /**
   * The scheduler. Ask the server what this person is due ten seconds into the
   * session, then once a minute; the answer names one card, or none. A heartbeat
   * carries the seconds of real use the server needs for the "after thirty
   * minutes" ask.
   */
  const [askedPopup, setAskedPopup] = useState<{
    kind: "contribution" | "survey";
    variant?: string;
    title?: string;
    body?: string;
  } | null>(null);

  useEffect(() => {
    if (authState !== "signed_in") return;
    let cancelled = false;

    const post = (body: Record<string, unknown>) =>
      fetch("/api/popups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, seconds: Math.round(secondsInApp.current) }),
      }).catch(() => {});

    void post({ event: "session_start" });

    const ask = async () => {
      if (cancelled) return;
      if (surveyOpen || supportOpen || thanksOpen) return;
      try {
        const res = await fetch(`/api/popups?seconds=${Math.round(secondsInApp.current)}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as {
          status: string;
          popup: { kind: "contribution" | "survey"; variant?: string; title?: string; body?: string } | null;
        };
        if (cancelled || data.status !== "ok" || !data.popup) return;
        setAskedPopup(data.popup);
        if (data.popup.kind === "contribution") setSupportOpen(true);
        else setSurveyOpen(true);
        void post({ event: "shown", kind: data.popup.kind });
      } catch {
        /* a popup is never worth an error on screen */
      }
    };

    const first = setTimeout(() => void ask(), POPUP_FIRST_ASK_MS);
    const poll = setInterval(() => void ask(), POPUP_POLL_MS);
    const beat = setInterval(() => void post({ event: "heartbeat", seconds: 60 }), POPUP_POLL_MS);

    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(poll);
      clearInterval(beat);
    };
  }, [authState, surveyOpen, supportOpen, thanksOpen]);

  const {
    points: pointState,
    award: awardPoints,
    refresh: refreshPointsNow,
    toasts: pointToasts,
  } = usePoints({ userId: authState === "signed_in" ? user?.id ?? null : null });

  useEffect(() => {
    awardPointsRef.current = awardPoints;
  }, [awardPoints]);

  /**
   * A chat pays when it is started AND finished: opening a conversation and
   * leaving it again, with at least two minutes in it. Closing the app mid-chat
   * is not a finished chat, so only a screen change counts.
   */
  useEffect(() => {
    if (authState !== "signed_in") return;
    const wasChat = activeScreen === "chat" || activeScreen === "messages";
    if (wasChat) {
      chatSession.current = chatSession.current ?? { id: "open", at: Date.now() };
      return;
    }
    const open = chatSession.current;
    chatSession.current = null;
    if (!open) return;
    if (Date.now() - open.at >= CHAT_SECONDS * 1000) {
      void awardPoints("chat_completed", "Started and finished a chat");
    }
  }, [activeScreen, authState, awardPoints]);

  /**
   * Watching a live match pays once, after a minute of actually being on the
   * live match's analysis screen — not for tapping it and leaving.
   */
  useEffect(() => {
    const live = activeScreen === "analysis" && selectedFixture?.status === "live";
    if (live) {
      liveSince.current = liveSince.current ?? Date.now();
      return;
    }
    const since = liveSince.current;
    liveSince.current = null;
    if (!since || livePaid.current) return;
    if (Date.now() - since >= LIVE_WATCH_SECONDS * 1000) {
      livePaid.current = true;
      void awardPoints("live_match_watched", "Watched a live match");
    }
  }, [activeScreen, selectedFixture, awardPoints]);

  // Any screen can ask for a fresh balance (the Account "Refresh" control does).
  useEffect(() => {
    const handler = () => void refreshPointsNow();
    window.addEventListener("scraypr:points-refresh", handler);
    return () => window.removeEventListener("scraypr:points-refresh", handler);
  }, [refreshPointsNow]);

  /** The one number every screen shows. Falls back to the profile balance so a
   *  slow /api/points call can never render a 0 for a signed-in player. */
  const livePoints = pointState?.points ?? user?.walletPoints ?? 0;

  // Opening the app on a new day pays the return bonus — the one award that
  // repeats once every task has been paid for good.
  const dailyAwarded = useRef(false);
  useEffect(() => {
    if (authState !== "signed_in" || dailyAwarded.current) return;
    dailyAwarded.current = true;
    void awardPoints("daily_return", "Back again today");
  }, [authState, awardPoints]);

  function showToast(msg: string) {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }

  // ── Visits, presence and activity (disclosed in /privacy) ────────────────
  // One heartbeat a minute while the app is open; that is what "online now" reads.
  useTracking(authState !== "checking");

  // ── Live fixtures ─────────────────────────────────────────────────────────
  // Start the shared polling loop once the user is in.
  useEffect(() => {
    if (authState === "signed_in") activateFixtures();
  }, [authState, activateFixtures]);

  // Followed = saved, on the slip, or predicted. Alerts are only for those, so a
  // Saturday of 60 live matches never turns into 60 toasts.
  const followedIds = useMemo(() => {
    const ids = new Set<string>();
    const add = (id: string) => {
      ids.add(id);
      const f = byId(id);
      if (f) ids.add(f.id);
    };
    savedMatchIds.forEach(add);
    bookingSlip.legs.forEach((l) => add(l.matchId));
    predictions.forEach((p) => add(p.matchId));
    return ids;
  }, [savedMatchIds, bookingSlip.legs, predictions, byId]);

  const onFixtureNotices = useEffectEvent((incoming: Parameters<Parameters<typeof subscribeFixtures>[0]>[0]) => {
    const mine = incoming.filter((n) => followedIds.has(n.fixtureId));
    if (!mine.length) return;
    pushNotices(mine);
    showToast(mine.slice(0, 2).map((n) => `${n.title}: ${n.body}`).join("  ·  "));
    // Outside the app window, use the browser's own notification when the user allowed it.
    if (
      user.pushNotifications &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted" &&
      document.visibilityState === "hidden"
    ) {
      for (const n of mine.slice(0, 3)) {
        new Notification(`${n.title} · ${n.leagueName}`, { body: n.body, tag: n.id });
      }
    }
  });
  useEffect(() => subscribeFixtures((incoming) => onFixtureNotices(incoming)), [subscribeFixtures]);

  // Picks that outlived their fixture are swept out as soon as the board lands.
  const prunedOnce = useRef<string>("");
  useEffect(() => {
    if (!liveFixtures.length) return;
    const stamp = `${liveFixtures.length}:${liveFixtures[0]?.id ?? ""}`;
    if (prunedOnce.current === stamp) return;
    prunedOnce.current = stamp;
    const known = new Set<string>();
    for (const f of liveFixtures) {
      known.add(f.id);
      if (f.sportyId) known.add(f.sportyId);
    }
    const dropped = bookingSlip.pruneUnknown(known);
    if (dropped > 0) {
      showToast(
        dropped === 1
          ? "One pick was no longer on the board, so it came off your slip."
          : `${dropped} picks were no longer on the board, so they came off your slip.`
      );
    }
  }, [liveFixtures, bookingSlip, showToast]);

  // Keep the last-seen copy of every saved match on this device, so a saved match
  // still opens after it leaves the board.
  useEffect(() => {
    if (!savedMatchIds.length) return;
    const saved = new Set(savedMatchIds);
    rememberMatches(liveFixtures.filter((f) => saved.has(f.id) || (!!f.sportyId && saved.has(f.sportyId))));
  }, [liveFixtures, savedMatchIds]);

  // A screen change must start at the top — without this the Fixtures heading
  // stayed hidden under the previous screen's scroll offset.
  useEffect(() => {
    const scroller = document.querySelector("[data-scraypr-scroll]");
    if (scroller) scroller.scrollTop = 0;
  }, [activeScreen]);

  // Capture the browser's install prompt as early as possible so the "Download"
  // button can use it later instead of showing dead instructions.
  useEffect(() => {
    armInstallPrompt();
  }, []);

  useEffect(() => {
    async function bootstrap() {
      try {
        // A bootstrap request that never lands must not leave the app on
        // "Restoring your session…" forever — the welcome screen is the safe
        // fallback.
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        const res = await fetch("/api/scraypr", {
          cache: "no-store",
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        const data = await res.json();

        if (data.status !== "ok") {
          setAuthState("signed_out");
          return;
        }

        if (data.authenticated && data.user) {
          setUser(data.user);
          setIsAdmin(Boolean(data.isAdmin));
          if (data.aiQuota) setAiQuota(data.aiQuota);
          if (data.predictions) setPredictions(data.predictions);
          if (data.savedMatchIds) setSavedMatchIds(data.savedMatchIds);
          if (data.conversations?.length) setConversations(data.conversations);
          if (data.messages?.length) setMessages(data.messages);
          setAuthState("signed_in");
          // A deep link (/board, /kwov, /chat …) wins over the default landing screen.
          setActiveScreen(initialScreen ?? "fixtures");
        } else {
          // No valid session -> welcome screen, not a sign-up wall.
          setAuthState("signed_out");
          setActiveScreen("splash");
        }
      } catch (err) {
        console.error("Failed to fetch initial Sportykit state:", err);
        setAuthState("signed_out");
        setActiveScreen("splash");
      }
    }
    bootstrap();
    // The route's screen is the landing screen; it must not re-run on navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Shared post-auth handling for sign-up and login. */
  async function enterApp(u: Partial<UserProfile>) {
    setUser((prev) => ({ ...prev, ...u }));
    setAuthState("signed_in");
    setAuthError(null);
    setActiveScreen(initialScreen ?? "fixtures");
    track("session_start");
    try {
      const res = await fetch("/api/scraypr", { cache: "no-store" });
      const data = await res.json();
      if (data.status === "ok" && data.authenticated) {
        if (data.user) setUser(data.user);
        setIsAdmin(Boolean(data.isAdmin));
        if (data.aiQuota) setAiQuota(data.aiQuota);
        if (data.predictions) setPredictions(data.predictions);
        if (data.savedMatchIds) setSavedMatchIds(data.savedMatchIds);
      }
    } catch {
      // Non-fatal: the account is already established.
    }
  }

  async function handleLogout() {
    try {
      await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
    } catch {
      // Clear locally regardless.
    }
    setAuthState("signed_out");
    setPredictions([]);
    setSavedMatchIds([]);
    setActiveScreen("splash");
    showToast("Signed out of Sportykit");
  }

  async function handleToggleSaveMatch(matchId: string) {
    // Saving a match is a bookmark, not a task: it does not pay.
    const exists = savedMatchIds.includes(matchId);
    setSavedMatchIds((prev) =>
      exists ? prev.filter((id) => id !== matchId) : [...prev, matchId]
    );
    showToast(
      exists ? "Removed from Saved Matches" : "Match bookmarked to My Account!"
    );

    try {
      await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_save_match", matchId }),
      });
    } catch {
      // fallback already handled optimistically
    }
  }

  async function handleSubmitPrediction(payload: {
    matchId: string;
    matchTitle: string;
    leagueName: string;
    kickoff: string;
    pickedOutcome: string;
    pickedLabel: string;
    predictedScore: string;
    confidence: number;
  }) {
    try {
      const res = await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit_prediction",
          ...payload,
          stakePoints: PICK_STAKE_POINTS,
        }),
      });
      const data = await res.json();
      if (data.status === "ok" && data.prediction) {
        setPredictions((prev) => [data.prediction, ...prev]);
        if (data.user) setUser(data.user);
        track("pick_locked", payload.pickedOutcome);
        showToast(
          data.user
            ? `Prediction locked in — ${data.user.walletPoints.toLocaleString()} pts left`
            : `Prediction locked in: ${payload.pickedLabel}`
        );
      }
    } catch {
      // Optimistic fallback
    }
  }

  async function handleDeletePrediction(id: number) {
    setPredictions((prev) => prev.filter((p) => p.id !== id));
    showToast("Prediction removed");
    try {
      await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_prediction", id }),
      });
    } catch {
      // Ignore
    }
  }

  async function handleSendMessage(payload: {
    conversationId: string;
    content: string;
    imageUrl?: string | null;
  }) {
    // A single message is not a task. The chat pays when it is opened and closed.
    chatSession.current = chatSession.current ?? { id: payload.conversationId, at: Date.now() };
    try {
      const res = await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_message",
          ...payload,
          senderName: user.username || "SportykitUser",
        }),
      });
      const data = await res.json();
      if (data.status === "ok" && data.message) {
        setMessages((prev) => [...prev, data.message]);
        setConversations((prev) =>
          prev.map((c) =>
            c.id === payload.conversationId ? { ...c, unreadCount: 0 } : c
          )
        );
      }
    } catch {
      // Optimistic fallback
      const nowLabel = new Date().toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      });
      setMessages((prev) => [
        ...prev,
        {
          conversationId: payload.conversationId,
          senderName: user.username,
          senderType: "user",
          content: payload.content || "Shared a matchday photo 🏟️",
          imageUrl: payload.imageUrl || null,
          timestampLabel: nowLabel,
        },
      ]);
    }
  }

  async function handleUpdateUser(patch: Partial<UserProfile>) {
    setUser((prev) => ({ ...prev, ...patch }));
    if (patch.pushNotifications === true) {
      // Real alerts: goals / kick-offs / full-time for matches you follow, while Sportykit is open.
      if (typeof Notification !== "undefined" && Notification.permission === "default") {
        void Notification.requestPermission();
      }
      showToast("Alerts on. Goals for saved matches show while Sportykit is open — join our Telegram channel for updates any time.");
    }
    try {
      const res = await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_settings", ...patch }),
      });
      const data = await res.json();
      if (data.status === "ok" && data.user) {
        setUser(data.user);
      }
    } catch {
      // Optimistic update kept
    }
  }

  function openMatchAnalysis(
    match: Fixture,
    tab: "analysis" | "stats" | "odds" = "analysis"
  ) {
    setSelectedFixture(match);
    track("match_viewed", `${match.home.short} v ${match.away.short}`);
    setAnalysisInitialTab(tab);
    setActiveScreen("analysis");
    // Reading analysis does not pay — asking us to think for you is not a task.
  }

  const signedInIdentity =
    authState === "signed_in"
      ? user?.username || user?.fullName || user?.email || null
      : null;

  // The direct-chat screen owns the full frame: its composer sits where the tabs
  // would be, so the tabs are hidden there on purpose.
  const showBottomNav =
    authState === "signed_in" &&
    !["splash", "signup", "login", "messages", "chat"].includes(activeScreen);

  const totalUnreadChat = conversations.reduce(
    (sum, c) => sum + (c.unreadCount || 0),
    0
  );

  // Shell navigation: one handler for the sidebar, the top bar and the bottom bar.
  const navigate = (screen: ScreenId) => {
    if (screen === "booking") setSlipMode("slip");
    setNavNonce((n) => n + 1);
    setActiveScreen(screen);
  };

  const shellProps = {
    screen: activeScreen,
    onNavigate: navigate,
    signedIn: authState === "signed_in",
    username: signedInIdentity ?? undefined,
    points: livePoints,
    slipCount: bookingSlip.legs.length,
    unreadChat: totalUnreadChat,
    onOpenAccount: () => navigate("account"),
    onOpenSlip: () => navigate("booking"),
    // The top-bar search is real: it opens Fixtures filtered by what was typed.
    onSearch: (q: string) => {
      setFixtureSearch(q);
      navigate("fixtures");
    },
  };


  return (
    <div className="h-[100dvh] w-full bg-[var(--sf-shell)] text-slate-100 flex flex-col overflow-hidden">
      {/* Top Quick Screen Switcher Bar for easy inspection across all 11 screens */}
      <TopBar {...shellProps} />

      {/* Main Content Container: Mobile-First Interactive Phone Viewport + Desktop Brand Showcase */}
      {/* SHELL: sidebar navigation on desktop, bottom bar on mobile. */}
      <div className="flex-1 min-h-0 w-full flex">
        {authState === "signed_in" && <Sidebar {...shellProps} />}

        <main className="flex-1 min-h-0 w-full grid grid-cols-1 lg:grid-cols-8 gap-4 px-0 sm:px-4 py-0 sm:py-4 items-stretch overflow-y-auto lg:overflow-hidden">

        {/* CENTER COLUMN: Primary Mobile-First Sportykit Application Frame */}
        <section className="lg:col-span-5 w-full max-w-[440px] lg:max-w-none mx-auto lg:rounded-2xl lg:border lg:border-white/6 lg:shadow-none lg:h-auto lg:max-h-none relative h-full min-h-0 max-h-[100dvh] sm:max-h-[790px] sm:h-[790px] sm:rounded-[38px] bg-[var(--sf-shell)] sm:border-[3px] sm:border-[var(--sf-raise)] sm:shadow-[0_24px_80px_rgba(14,165,233,0.22)] overflow-hidden flex flex-col">
          {/* iOS "Add to Home Screen" guidance — iOS has no install prompt, so we
              show the gesture instead of pretending to download an app file. */}
          <AddToHomeSheet open={showIosInstall} onClose={() => setShowIosInstall(false)} />
          <InstallSheet
            open={showInstallAsk}
            onClose={() => setShowInstallAsk(false)}
            onComputer={() => void handleComputerInstall()}
          />

          {/* Points earned — the reward lands on whichever screen paid it. */}
          {pointToasts.length > 0 && (
            <div className="pointer-events-none fixed sm:absolute top-16 right-3 z-50 flex flex-col gap-1.5">
              {pointToasts.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[var(--sf-panel)]/95 border border-amber-300/50 shadow-[0_6px_18px_rgba(0,0,0,0.5)] text-[12px] font-bold text-amber-200"
                >
                  <Coins className="w-3.5 h-3.5 text-amber-300" />
                  +{t.points} pts
                  <span className="font-medium text-amber-200/70">{t.label}</span>
                </div>
              ))}
            </div>
          )}

          {/* Toast Feedback Banner */}
          {toastMessage && (
            <div className="fixed sm:absolute top-14 left-4 right-4 z-50 px-4 py-2.5 rounded-2xl bg-[var(--sf-panel)]/95 border border-cyan-400/50 shadow-[0_8px_24px_rgba(34,211,238,0.3)] flex items-center gap-2 text-xs font-semibold text-cyan-200">
              <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>{toastMessage}</span>
            </div>
          )}

          {authState === "signed_in" && <InstallBanner onInstall={() => void handleDownloadApp()} />}

          {/* ONE scroll region. The header/nav are flex siblings outside it, so the
              footer can never drift below the fold or be clipped by overflow. */}
          <div
            data-scraypr-scroll
            className={
              /* Full-height screens (chat, direct messages, Kwov, admin) own their
                 own scroll area. Wrapping them in a second scroller made touch
                 gestures fight each other and pushed the composer off the screen. */
              SCREENS_THAT_SCROLL_THEMSELVES.has(activeScreen)
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "min-h-0 flex-1 overflow-y-auto overscroll-contain"
            }
          >
          {/* GATE: while the session is being checked, show a quiet loader rather
              than flashing the welcome screen at an already signed-in user. */}
          {authState === "checking" && (
            /* No session-speak here. While the check runs the mark sits still and
               the motto types itself out — the wait is a second, and the user
               should be told what the product is, not what the browser is doing. */
            <div className="flex flex-col items-center justify-center min-h-[70vh] gap-5 px-6">
              {/* The mark animates while the shell decides who you are — the wait
                  is never a blank screen, and never a spinner. */}
              <span className="relative grid place-items-center w-[88px] h-[88px]">
                <span className="sf-logo-halo" aria-hidden="true" />
                <span className="sf-logo-breathe relative">
                  <SportykitLogo size={64} />
                </span>
              </span>
              <TypingMotto />
            </div>
          )}

          {/* SCREEN A: SPLASH — only for visitors without a session */}
          {authState === "signed_out" && activeScreen === "splash" && (
            <SplashScreen onNavigate={(s) => setActiveScreen(s)} onInstall={() => void handleDownloadApp()} />
          )}

          {/* SCREEN B: SIGN UP — hidden entirely once signed in */}
          {authState === "signed_out" && activeScreen === "signup" && (
            <SignUpScreen
              onNavigate={(s) => setActiveScreen(s)}
              onAuthSuccess={(u) => {
                showToast(`Welcome to Sportykit, ${u.username}!`);
                void enterApp(u);
                /* No card on the signing-up screen itself. It used to open here,
                   which meant a brand-new account was asked to donate before it
                   had seen a single fixture — and before its own SCR code had
                   been fetched, so the sheet showed a placeholder code. The ask
                   now waits for two minutes of real use (see the clock above). */
              }}
            />
          )}

          {/* SCREEN C: LOGIN — hidden entirely once signed in */}
          {authState === "signed_out" && activeScreen === "login" && (
            <LoginScreen
              onNavigate={(s) => setActiveScreen(s)}
              onAuthSuccess={(u) => {
                showToast(`Welcome back, ${u.username}!`);
                void enterApp(u);
              }}
            />
          )}

          {/* SCREEN D: HOME DASHBOARD */}
          {authState === "signed_in" && activeScreen === "aipicks" && (
            <AIPicksView showToast={showToast} onNavigate={setActiveScreen} />
          )}

          {/* SCREEN E: MATCH DETAILS — live */}
          {authState === "signed_in" && activeScreen === "analysis" && selectedFixture && (
            <MatchAnalysisView
              key={selectedFixture.id}
              fixture={selectedFixture}
              initialTab={analysisInitialTab}
              isSaved={savedMatchIds.includes(selectedFixture.id) || (!!selectedFixture.sportyId && savedMatchIds.includes(selectedFixture.sportyId))}
              onToggleSave={handleToggleSaveMatch}
              onSubmitPrediction={handleSubmitPrediction}
              onBackHome={() => setActiveScreen("fixtures")}
              slipMarket={bookingSlip.marketForMatch(selectedFixture.sportyId ?? selectedFixture.id)}
              onToggleSlipMarket={(market) => {
                const leg = bookableLeg(byId(selectedFixture.id) ?? selectedFixture, market);
                if (!leg) {
                  showToast("That price isn't available right now.");
                  return;
                }
                bookingSlip.selectLiveMarket(leg, market);
              }}
              slipLegCount={bookingSlip.legs.length}
              onOpenSlip={() => setActiveScreen("booking")}
              showToast={showToast}
            />
          )}

          {/* SCREEN F: FIXTURES — live */}
          {authState === "signed_in" && activeScreen === "fixtures" && (
            <FixturesScreen
              day={fixtureDay}
              onDayChange={setFixtureDay}
              search={fixtureSearch}
              onSearchChange={setFixtureSearch}
              leagueFilter={fixtureLeagueFilter}
              onLeagueFilterChange={setFixtureLeagueFilter}
              mode={fixtureMode}
              onModeChange={setFixtureMode}
              onOpenMatch={(f) => openMatchAnalysis(f, "analysis")}
              savedIds={savedMatchIds}
              slipMatchIds={bookingSlip.legs.map((l) => l.matchId)}
              onSaveMatch={(f) => void handleToggleSaveMatch(f.id)}
              onAddToSlip={(f) => {
                // The market's most-likely 1X2 outcome goes on the slip, at the bookmaker's real price.
                const existing = bookingSlip.marketForMatch(f.sportyId ?? f.id);
                const market = existing ?? topOutcome(f);
                const leg = market ? bookableLeg(f, market) : null;
                if (!leg || !market) {
                  showToast("This match has no bookable price right now.");
                  return;
                }
                bookingSlip.selectLiveMarket(leg, market);
                showToast(
                  existing
                    ? `Removed ${f.home.short} v ${f.away.short} from your slip`
                    : `${leg.marketLabel} @ ${leg.odds.toFixed(2)} added to your slip`
                );
              }}
            />
          )}

          {/* ADMIN: operator's own stream servers */}
          {authState === "signed_in" && activeScreen === "admin" && (
            <AdminView onBack={() => setActiveScreen("account")} />
          )}

          {/* SCREEN M: KWOV — the company browser, running inside Sportykit.
              Explore (news, videos, pictures, clubs) stays reachable from Account. */}
          {authState === "signed_in" && activeScreen === "explore" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <KwovView onExit={() => setActiveScreen("fixtures")} />
            </div>
          )}

          {/* SCREEN N: DIRECT CHAT — opened from the community list; the bottom
              tabs step aside so the composer owns the bottom edge. */}
          {authState === "signed_in" && activeScreen === "messages" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <DirectChatView
                myCode={userProfileCode}
                myName={user.username || user.fullName || "Sportykit User"}
                myAvatar={user.avatarUrl ?? null}
                onBack={() => setActiveScreen("chat")}
                onHome={() => setActiveScreen("fixtures")}
              />
            </div>
          )}

          {/* SCREEN I: CHAT — a standard messenger. No pill strip across the top
              and no bottom tab bar underneath: the conversation owns the screen,
              the composer sits on the bottom edge, and the back key in the header
              returns to Sportykit. The AI room lives in the header as one action. */}
          {authState === "signed_in" && activeScreen === "chat" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex min-h-0 flex-1 flex-col">
                {chatMode === "ai" ? (
                  <AIChatView
                    onBack={() => setChatMode("community")}
                    initialQuota={aiQuota}
                  />
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col">
                    <ChatView
                      conversations={conversations}
                      messages={messages}
                      currentUsername={user.username || "SportykitUser"}
                      onSendMessage={handleSendMessage}
                      myCode={userProfileCode}
                      onOpenDirect={() => setActiveScreen("messages")}
                      onHome={() => setActiveScreen("fixtures")}
                      onOpenAI={() => setChatMode("ai")}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SCREEN L: SLIP — the booking slip and the AI codes live together. */}
          {authState === "signed_in" && activeScreen === "booking" && (
            <div className="flex flex-col h-full min-h-0">
              <div className="shrink-0 flex gap-1.5 px-3 pt-2.5 pb-2">
                {(
                  [
                    { id: "slip" as const, label: "My Board", icon: Ticket },
                    { id: "ai" as const, label: "AI Picks", icon: Target },
                  ]
                ).map((tab) => {
                  const Icon = tab.icon;
                  const on = slipMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSlipMode(tab.id)}
                      aria-pressed={on}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-bold cursor-pointer transition-all border ${
                        on
                          ? "bg-[var(--sf-raise)] border-[var(--sf-line2)] text-[var(--sf-ink)]"
                          : "bg-transparent border-transparent text-[var(--sf-muted)] hover:text-[var(--sf-ink)]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                      {tab.id === "slip" && bookingSlip.legs.length > 0 && (
                        <span className="ml-0.5 px-1.5 rounded-full bg-[var(--sf-accent)] font-mono text-[9px] font-semibold text-[var(--sf-on-accent)]">
                          {bookingSlip.legs.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto">
                {slipMode === "ai" ? (
                  <AIPicksView showToast={showToast} onNavigate={setActiveScreen} />
                ) : (
            <BookingSlipView
              slip={bookingSlip}
              onOpenFixtures={() => setActiveScreen("fixtures")}
              onOpenMatch={(m) => openMatchAnalysis(m, "odds")}
              showToast={showToast}
                />
                )}
              </div>
            </div>
          )}

          {/* SCREEN J: ACCOUNT / PROFILE */}
          {authState === "signed_in" && activeScreen === "account" && (
            <AccountView
              key={`account-${navNonce}`}
              user={{ ...user, membershipTier: planLabel }}
              predictions={predictions}
              savedMatchIds={savedMatchIds}
              onToggleSavedMatch={(id) => void handleToggleSaveMatch(id)}
              notices={notices}
              unreadNotices={unreadNotices}
              onMarkNoticesRead={markAllNoticesRead}
              onClearNotices={clearNotices}
              onDeletePrediction={handleDeletePrediction}
              onOpenMatch={(m) => openMatchAnalysis(m, "analysis")}
              onOpenSettings={() => setActiveScreen("settings")}
              onUpdateUser={handleUpdateUser}
              onLogout={handleLogout}
              onOpenBookingSlip={() => setActiveScreen("booking")}
              onDownloadApp={() => void handleDownloadApp()}
              savedSlipCount={bookingSlip.savedSlips.length}
              isAdmin={isAdmin}
              onOpenAdmin={() => setActiveScreen("admin")}
              points={pointState}
              onOpenExplore={() => setActiveScreen("explore")}
              onOpenSupport={() => setSupportOpen(true)}
            />
          )}

          {/* SCREEN K: SETTINGS */}
          {authState === "signed_in" && activeScreen === "settings" && (
            <SettingsView
              user={user}
              onUpdateUser={handleUpdateUser}
              onBackToAccount={() => setActiveScreen("account")}
              onOpenSupport={() => setSupportOpen(true)}
            />
          )}

          </div>
          {/* 5-DESTINATION BOTTOM NAVIGATION: AI PICKS | FIXTURES | SLIP | CHAT | ACCOUNT.
              Static flex child — it stays welded to the bottom of the frame and is
              never pushed off-screen, however long the content above gets. */}
          {showBottomNav && <BottomNav {...shellProps} />}
        </section>

        {/* RIGHT COLUMN (Desktop Companion): My Predictions Slip + Live Predictor Chat Preview */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-5">
          {/* Active Prediction Slip Card */}
          <div className="scraypr-glass-card rounded-2xl p-4 space-y-3 border border-cyan-400/25">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                <Target className="w-4 h-4 text-cyan-400" />
                My Predictions ({predictions.length})
              </h3>
              <button
                type="button"
                onClick={() => setActiveScreen("account")}
                className="text-[11px] font-semibold text-cyan-300 hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>

            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {predictions.slice(0, 3).map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-2xl bg-[var(--sf-panel)] border border-white/10 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between text-[10px] text-cyan-300 font-semibold">
                    <span>{p.leagueName}</span>
                    <span>{p.kickoff}</span>
                  </div>
                  <div className="font-bold text-white">{p.matchTitle}</div>
                  <div className="text-purple-300 font-semibold text-[11px]">
                    {p.pickedLabel}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                featuredMatch ? openMatchAnalysis(featuredMatch, "analysis") : setActiveScreen("fixtures")
              }
              className="w-full py-2.5 rounded-xl text-xs font-bold text-white scraypr-btn-gradient flex items-center justify-center gap-1 cursor-pointer"
            >
              <span>
                {featuredMatch
                  ? `${featuredMatch.status === "live" ? "Live: " : "Next: "}${featuredMatch.home.short} v ${featuredMatch.away.short}`
                  : "Open fixtures"}
              </span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Live Chat Quick Access Card */}
          <div className="scraypr-glass-card rounded-3xl p-5 space-y-3 border border-purple-400/25">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-white">
                Matchday Chat Lounge
              </h3>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                Live
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Join predictors discussing{" "}
              <strong className="text-white">
                {featuredMatch ? `${featuredMatch.home.short} vs. ${featuredMatch.away.short}` : "today's matches"}
              </strong>{" "}
              and share picks in real time.
            </p>
            <button
              type="button"
              onClick={() => setActiveScreen("chat")}
              className="w-full py-2.5 rounded-xl bg-[var(--sf-raise)] hover:bg-[var(--sf-line)] border border-cyan-400/30 text-xs font-bold text-cyan-300 cursor-pointer"
            >
              Open Predictor Chat →
            </button>
          </div>

          {/* Booking-code shortcut: the headline live feature, one click away */}
          <div className="scraypr-glass-card rounded-3xl p-4 space-y-2 border border-emerald-400/25 text-[11px] text-slate-300">
            <div className="font-bold text-white flex items-center gap-1.5">
              <Ticket className="w-3.5 h-3.5 text-emerald-300" />
              Real booking codes
            </div>
            <p className="leading-relaxed text-slate-400">
              Build a slip from live SportyBet odds and Sportykit returns a genuine
              booking code you can load in the SportyBet app.
            </p>
            <button
              type="button"
              onClick={() => setActiveScreen("booking")}
              className="text-emerald-300 font-semibold hover:underline cursor-pointer"
            >
              Open Booking Slip →
            </button>
          </div>
        </aside>
        </main>
      </div>

      {/* The support card — asked after sign-up, and again if nothing came of it. */}
      {authState === "signed_in" && (
        <SupportPopup
          open={supportOpen}
          onClose={() => {
            setSupportOpen(false);
            setAskedPopup(null);
            void fetch("/api/popups", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ event: "dismissed", kind: "contribution" }),
            }).catch(() => {});
          }}
          showToast={showToast}
          userCode={userProfileCode}
        />
      )}

      {/* Confirmation of a contribution an admin has verified. */}
      {authState === "signed_in" && (
        <ThankYouPopup
          open={thanksOpen}
          scrCode={thanksCode}
          onClose={() => {
            setThanksOpen(false);
            if (thanksId) {
              void fetch("/api/contributions", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: thanksId }),
              }).catch(() => {});
            }
          }}
        />
      )}

      {/* "How is it going?" — once a session at most, after a little while. */}
      {authState === "signed_in" && (
        <SurveyPopup
          open={surveyOpen}
          seconds={secondsInApp.current}
          title={askedPopup?.title}
          body={askedPopup?.body}
          onAnswered={() =>
            void fetch("/api/popups", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ event: "answered", kind: "survey" }),
            }).catch(() => {})
          }
          onClose={() => {
            setSurveyOpen(false);
            setAskedPopup(null);
            void fetch("/api/popups", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ event: "dismissed", kind: "survey" }),
            }).catch(() => {});
          }}
        />
      )}
    </div>
  );
}

/** The app, with one live-fixtures loop shared by every screen. */
export function SportykitApp({ initialScreen }: { initialScreen?: ScreenId } = {}) {
  return (
    <FixturesProvider>
      <SportykitAppInner initialScreen={initialScreen} />
    </FixturesProvider>
  );
}
