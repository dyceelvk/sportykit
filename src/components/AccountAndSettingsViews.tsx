"use client";

import { APP_NAME, APP_TAGLINE, APP_VERSION } from "@/lib/version";
import {
  PAYOUT_FLOOR_COINS,
  PAYOUT_FLOOR_NAIRA,
  REFERRAL_COINS,
  WELCOME_COINS,
} from "@/lib/economy";
import { installCopy, installTarget } from "@/lib/download-app";
import { RielosSignature } from "./brand/Rielos";
import React, { useState } from "react";
import { ProfileHero } from "./ProfileHero";
import {
  ArrowLeft,
  ChevronRight,
  Compass,
  HeartHandshake,
  Download,
  Trophy,
  ClipboardList,
  Wallet,
  Bell,
  Settings,
  HelpCircle,
  LogOut,
  Lock,
  Bookmark,
  Sliders,
  Volume2,
  Moon,
  Globe,
  ShieldCheck,
  FileText,
  Info,
  Trash2,
  CheckCircle2,
  Ticket,
  Coins,
  Radio,
  Send,
  Gift,
} from "lucide-react";
import { SportykitLogo } from "./SportykitGraphics";
import { TeamLogo } from "./TeamLogo";
import { StatusChip } from "./StatusChip";
import { useFixtures } from "@/lib/use-fixtures";
import { recallMatch } from "@/lib/saved-snapshots";
import { dayLabel, hasStarted, isLive, kickoffTime } from "@/lib/football/client";
import type { Fixture } from "@/lib/football/types";
import type { NoticeItem } from "@/lib/use-notifications";
import { RewardsView } from "./RewardsView";
import { TelegramCard } from "./TelegramCard";
import { EXTERNAL_LINK_PROPS, TELEGRAM_CHANNEL_URL } from "@/lib/community";

export interface UserProfile {
  id?: number;
  fullName: string;
  username: string;
  email: string;
  membershipTier: string;
  walletPoints: number;
  pushNotifications: boolean;
  soundAlerts: boolean;
  darkMode: boolean;
  language: string;
  /** Permanent public lookup code — the only way other users find you. */
  userCode?: string | null;
  avatarUrl?: string | null;
  /** When the account was created — used to pace the support reminder. */
  createdAt?: string | null;
}

export interface UserPredictionItem {
  id: number;
  matchId: string;
  matchTitle: string;
  leagueName: string;
  kickoff: string;
  pickedOutcome: string;
  pickedLabel: string;
  predictedScore: string;
  confidence: number;
  stakePoints: number;
  status: string;
}

type AccountSubView =
  | "main"
  | "predictions"
  | "saved"
  | "wallet"
  | "notifications"
  | "preferences"
  | "rewards"
  | "invite"
  | "help";

export function AccountView({
  user,
  predictions,
  savedMatchIds,
  onToggleSavedMatch,
  notices = [],
  unreadNotices = 0,
  onMarkNoticesRead,
  onClearNotices,
  onDeletePrediction,
  onOpenMatch,
  onOpenSettings,
  onUpdateUser,
  onLogout,
  onOpenBookingSlip,
  savedSlipCount = 0,
  onDownloadApp,
  onOpenAdmin,
  isAdmin = false,
  points,
  onOpenExplore,
  onOpenSupport,
}: {
  user: UserProfile;
  /** Live loyalty balance + ledger, owned by the app shell. */
  points?: import("@/lib/use-points").PointsState | null;
  /** Explore (news, transfers, world club directory) lives off the five tabs. */
  onOpenExplore?: () => void;
  /** Opens the support (donation) card. */
  onOpenSupport?: () => void;
  predictions: UserPredictionItem[];
  savedMatchIds: string[];
  onToggleSavedMatch?: (matchId: string) => void;
  /** Real alerts for matches the user follows (goals, kick-off, full-time). */
  notices?: NoticeItem[];
  unreadNotices?: number;
  onMarkNoticesRead?: () => void;
  onClearNotices?: () => void;
  onDeletePrediction: (id: number) => Promise<void>;
  onOpenMatch: (match: Fixture) => void;
  onOpenSettings: () => void;
  onUpdateUser: (patch: Partial<UserProfile>) => Promise<void>;
  onLogout: () => void;
  /** Opens the Booking Slip screen (saved slips live there). */
  onOpenBookingSlip?: () => void;
  savedSlipCount?: number;
  /** Installs the app (PWA) — real install prompt, never a fake APK. */
  onDownloadApp?: () => void;
  /** Opens the stream-server admin console (operator accounts only). */
  onOpenAdmin?: () => void;
  isAdmin?: boolean;
}) {
  // Live points, read from the server-backed ledger via the shell. Never a
  // constant: if the ledger has not answered yet we fall back to the profile
  // balance rather than showing 0.
  const pointsState = points ?? null;
  const livePoints = pointsState?.points ?? user.walletPoints ?? 0;
  const [refreshKey, setRefreshKey] = useState(0);
  const refreshPoints = () => {
    setRefreshKey((k) => k + 1);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("scraypr:points-refresh"));
    }
  };

  const [subView, setSubView] = useState<AccountSubView>("main");
  /**
   * What the install row says depends on the device in hand: "Add to Home
   * Screen" on an iPhone (there is no app file to download), "Install the app"
   * on Android and desktop. Resolved after mount so the server and the first
   * client paint agree, and hidden once the app is already installed.
   */
  const [install, setInstall] = useState<{
    show: boolean;
    label: string;
    badge: string | null;
    cta: string;
    headline: string;
  }>({ show: false, label: "Install the app", badge: "Install", cta: "Install", headline: "" });

  React.useEffect(() => {
    const copy = installCopy();
    setInstall({ show: installTarget() !== "installed", ...copy });
  }, []);
  const [oddsFormat, setOddsFormat] = useState<
    "Decimal (1.62)" | "Fractional (5/8)" | "American (-160)"
  >("Decimal (1.62)");
  const [timezone, setTimezone] = useState<"BST (London)" | "UTC" | "EST (NY)">(
    "BST (London)"
  );
  const [editingUsername, setEditingUsername] = useState(user.username);
  const [savedNotice, setSavedNotice] = useState(false);

  const { byId } = useFixtures();
  const savedMatchesList = savedMatchIds
    .map((id) => byId(id) ?? recallMatch(id))
    .filter((f): f is Fixture => !!f);
  const unresolvedSaved = savedMatchIds.length - savedMatchesList.length;

  if (subView !== "main") {
    return (
      <div className="flex flex-col pb-24 px-4 pt-4 space-y-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSubView("main")}
            className="w-10 h-10 rounded-xl scraypr-glass-pill flex items-center justify-center text-slate-200 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg font-extrabold text-white capitalize">
            {subView === "predictions"
              ? "My Predictions"
              : subView === "saved"
              ? "Saved Matches"
              : subView === "wallet"
              ? "My Wallet"
              : subView === "notifications"
              ? "Notifications"
              : subView === "preferences"
              ? "Account Preferences"
              : subView === "invite"
              ? "Invite a friend"
              : subView === "rewards"
              ? "Rewards"
              : "Help & Support"}
          </h1>
          <div className="w-10" />
        </div>

        {/* SUBVIEW: MY PREDICTIONS */}
        {subView === "predictions" && (
          <div className="space-y-3">
            {predictions.length === 0 ? (
              <div className="scraypr-glass-card rounded-3xl p-6 text-center text-xs text-slate-300">
                No predictions yet. Open any upcoming match and lock in your pick — it settles by itself when the match finishes.
              </div>
            ) : (
              predictions.map((pred) => {
                const linkedMatch = byId(pred.matchId) ?? recallMatch(pred.matchId);
                const started = linkedMatch ? hasStarted(linkedMatch) : false;
                const finished = linkedMatch?.status === "finished";
                const hs = linkedMatch?.home.score ?? 0;
                const as = linkedMatch?.away.score ?? 0;
                const actual = hs > as ? "HOME_WIN" : as > hs ? "AWAY_WIN" : "DRAW";
                const outcome = finished ? (pred.pickedOutcome === actual ? "Won" : "Lost") : null;
                return (
                  <div
                    key={pred.id}
                    className="scraypr-glass-card rounded-2xl p-4 space-y-2.5 border border-cyan-400/25"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-[11px] font-semibold text-cyan-300 bg-cyan-500/15 px-2.5 py-0.5 rounded-full">
                        {pred.leagueName} • {pred.kickoff}
                      </span>
                      {outcome ? (
                        <span
                          className={`shrink-0 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full ${
                            outcome === "Won"
                              ? "text-emerald-300 bg-emerald-500/15"
                              : "text-red-300 bg-red-500/15"
                          }`}
                        >
                          {outcome}
                        </span>
                      ) : linkedMatch && isLive(linkedMatch) ? (
                        <StatusChip fixture={linkedMatch} />
                      ) : (
                        <span className="shrink-0 text-[11px] font-bold text-amber-200 bg-amber-500/15 px-2.5 py-0.5 rounded-full">
                          {pred.status || "Pending"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-extrabold text-white truncate">
                          {pred.matchTitle}
                        </h3>
                        <p className="text-xs text-purple-300 font-semibold mt-0.5">
                          {pred.pickedLabel} • Score: {pred.predictedScore}
                        </p>
                        {linkedMatch && started && (
                          <p className="mt-1 text-xs text-slate-300">
                            {finished ? "Final" : "Now"}:{" "}
                            <span className="font-bold text-white tabular-nums">
                              {hs} - {as}
                            </span>
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {linkedMatch && (
                          <button
                            type="button"
                            onClick={() => onOpenMatch(linkedMatch)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-blue-500/20 text-cyan-200 text-xs font-bold hover:bg-blue-500/30 cursor-pointer"
                          >
                            View
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeletePrediction(pred.id)}
                          className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/15 text-red-300 hover:bg-red-500/25 cursor-pointer"
                          title="Delete prediction"
                          aria-label="Delete prediction"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* SUBVIEW: SAVED MATCHES */}
        {subView === "saved" && (
          <div className="space-y-3">
            {savedMatchIds.length === 0 ? (
              <div className="scraypr-glass-card rounded-3xl p-6 text-center text-xs text-slate-300">
                You have no saved matches yet. Tap the bookmark on any fixture to follow it here — you&apos;ll get goal and
                full-time alerts for the matches you save.
              </div>
            ) : (
              <>
                {savedMatchesList.map((m) => (
                  <div key={m.id} className="flex items-stretch gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenMatch(m)}
                      className="min-w-0 flex-1 scraypr-glass-card rounded-2xl p-3.5 flex items-center justify-between gap-2 text-left hover:border-cyan-400/40 cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <TeamLogo team={m.home} size={34} />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-white">
                            {m.home.short} vs {m.away.short}
                          </div>
                          <div className="truncate text-xs text-slate-400">
                            {m.league.name} • {dayLabel(m.kickoff)} {kickoffTime(m.kickoff)}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {hasStarted(m) && (
                          <span className="text-sm font-extrabold tabular-nums text-white">
                            {m.home.score ?? 0}-{m.away.score ?? 0}
                          </span>
                        )}
                        <StatusChip fixture={m} />
                        <ChevronRight className="h-4 w-4 text-slate-400" />
                      </div>
                    </button>
                    {onToggleSavedMatch && (
                      <button
                        type="button"
                        onClick={() => onToggleSavedMatch(m.id)}
                        aria-label="Remove from saved matches"
                        title="Remove from saved matches"
                        className="flex w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-300/35 bg-amber-400/15 text-amber-200 cursor-pointer"
                      >
                        <Bookmark className="h-4 w-4" fill="currentColor" />
                      </button>
                    )}
                  </div>
                ))}
                {unresolvedSaved > 0 && (
                  <p className="px-1 text-[11px] text-slate-400">
                    {unresolvedSaved} older saved {unresolvedSaved === 1 ? "match is" : "matches are"} no longer on the board.
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {/* SUBVIEW: MY POINTS — the live ledger, never a hardcoded row */}
        {subView === "wallet" && (
          <div className="space-y-4">
            <div className="scraypr-glass-card rounded-3xl p-6 text-center border border-amber-300/35 bg-[linear-gradient(160deg,var(--sf-panel),var(--sf-panel))]">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-200">
                Sportykit Points Balance
              </span>
              <div className="mt-2 text-[42px] leading-none font-extrabold text-white">
                {livePoints.toLocaleString()}
                <span className="ml-1.5 text-base font-bold text-amber-200/70">PTS</span>
              </div>
              <p className="mt-2 text-xs text-slate-300">
                = {" "}
                <span className="font-bold text-emerald-300">
                  {(pointsState?.coins ?? Math.floor(livePoints / 100)).toLocaleString()} coins
                </span>{" "}
                (₦{(pointsState?.naira ?? livePoints / 10000).toFixed(2)}) · 100 points = 1 coin,
                100 coins = ₦1
              </p>
              {pointsState?.rankLabel && (
                <p className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-400/15 text-[11px] font-bold text-amber-200">
                  <Trophy className="w-3.5 h-3.5" />
                  {pointsState.rankLabel} tier
                  {pointsState.nextRank
                    ? ` · ${pointsState.nextRank.remaining.toLocaleString()} pts to ${pointsState.nextRank.label}`
                    : " · top tier"}
                </p>
              )}
            </div>

            {/* The task list — each pays once, then never again */}
            <div className="scraypr-glass-card rounded-3xl p-5 space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Tasks that pay
                </h3>
                <span className="text-[10px] text-slate-500">
                  {pointsState ? `${pointsState.tasksDone}/${pointsState.tasksTotal} done` : ""}
                </span>
              </div>
              <p className="text-[10.5px] leading-relaxed text-slate-400">
                Each task pays once, the first time you truly finish it. Predicting and
                analysing pay nothing. Coming back pays every day.
              </p>
              <div className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-white/[0.07]">
                <span className="text-slate-200">Back again today</span>
                <span className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] text-slate-500">
                    {pointsState?.returnedToday ? "paid today" : "once a day"}
                  </span>
                  <span className={`font-bold ${pointsState?.returnedToday ? "text-slate-500" : "text-emerald-400"}`}>
                    +{pointsState?.returnPoints ?? 100} PTS
                  </span>
                </span>
              </div>
              {(pointsState?.tasks ?? []).map((a) => (
                <div
                  key={a.action}
                  className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-white/[0.07] last:border-0"
                  title={a.hint}
                >
                  <span className={a.done ? "text-slate-500" : "text-slate-200"}>{a.label}</span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] text-slate-500">{a.done ? "paid" : "not yet"}</span>
                    <span className={`font-bold ${a.done ? "text-slate-500" : "text-emerald-400"}`}>
                      +{a.points} PTS
                    </span>
                  </span>
                </div>
              ))}
              {!pointsState && (
                <p className="text-[11px] text-slate-400">Loading your tasks…</p>
              )}
            </div>

            {/* INVITE A FRIEND — a link that pays, and says so plainly */}
            <InviteCard />

                        {/* History straight from the ledger */}
            <div className="scraypr-glass-card rounded-3xl p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Points activity
                </h3>
                <button
                  type="button"
                  onClick={() => void refreshPoints()}
                  className="text-[10px] font-bold text-cyan-300 cursor-pointer"
                >
                  Refresh
                </button>
              </div>
              {(pointsState?.history ?? []).slice(0, 8).map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-white/[0.07] last:border-0"
                >
                  <div className="min-w-0">
                    <p className="text-slate-200 truncate">{h.note || h.action}</p>
                    <p className="text-[10px] text-slate-500">{h.at}</p>
                  </div>
                  <span
                    className={`font-bold shrink-0 ${
                      h.points >= 0 ? "text-emerald-400" : "text-rose-300"
                    }`}
                  >
                    {h.points >= 0 ? "+" : ""}
                    {h.points} PTS
                  </span>
                </div>
              ))}
              {pointsState && pointsState.history.length === 0 && (
                <p className="text-[11px] text-slate-400">
                  No activity yet — open a fixture to start earning.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSubView("rewards")}
              className="w-full py-3 rounded-2xl bg-[linear-gradient(135deg,var(--sf-accent),var(--sf-accent))] text-white text-sm font-extrabold cursor-pointer flex items-center justify-center gap-1.5"
            >
              Cash out points
              <ChevronRight className="w-4 h-4" />
            </button>
            <p className="-mt-1 text-center text-[10.5px] text-slate-400">
              Cash-out opens at ₦{PAYOUT_FLOOR_NAIRA.toLocaleString()} —{" "}
              {PAYOUT_FLOOR_COINS.toLocaleString()} coins. You are holding{" "}
              <span className="font-bold text-amber-200">
                {(pointsState?.coins ?? 0).toLocaleString()} coins
              </span>
              .
            </p>
          </div>
        )}

        {/* SUBVIEW: NOTIFICATIONS */}
        {subView === "notifications" && (
          <div className="space-y-3">
            <TelegramCard variant="banner" />
            {notices.length === 0 ? (
              <div className="scraypr-glass-card rounded-3xl p-6 text-center text-xs leading-relaxed text-slate-300">
                No alerts yet. Save a match, add it to your slip or lock in a pick — goals, kick-off, half-time and full-time
                for those matches appear here as they happen.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between px-1 text-[11px] text-slate-400">
                  <span>{notices.length} recent alert{notices.length === 1 ? "" : "s"}</span>
                  <button
                    type="button"
                    onClick={onClearNotices}
                    className="min-h-[40px] px-2 font-semibold text-cyan-300 cursor-pointer"
                  >
                    Clear all
                  </button>
                </div>
                {notices.map((n) => (
                  <div
                    key={n.id}
                    className="scraypr-glass-card rounded-2xl p-4 space-y-1 border-l-4 border-l-cyan-400"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">{n.title}</span>
                      <span className="shrink-0 text-[10px] text-cyan-300">
                        {new Date(n.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-300">{n.body}</p>
                    <p className="text-[10.5px] text-slate-500">{n.leagueName}</p>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {/* SUBVIEW: REWARDS — coins, points, payout account, claims */}
        {subView === "invite" && (
          <div className="space-y-3">
            <InviteCard />
            <div className="scraypr-glass-card rounded-3xl p-5 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">How it pays</h3>
              <ul className="space-y-1.5 text-[11.5px] leading-relaxed text-slate-400">
                <li>
                  · A friend who joins on your link gets{" "}
                  <span className="font-bold text-emerald-300">{WELCOME_COINS} coins</span> to start.
                </li>
                <li>
                  · You get{" "}
                  <span className="font-bold text-emerald-300">
                    {REFERRAL_COINS.toLocaleString()} coins
                  </span>{" "}
                  when they sign up — that is ₦20.
                </li>
                <li>· Cash-out opens at ₦{PAYOUT_FLOOR_NAIRA.toLocaleString()}, so keep inviting.</li>
                <li>· A click is not a friend: nothing is paid until the account exists.</li>
              </ul>
            </div>
          </div>
        )}
        {subView === "rewards" && <RewardsView onBack={() => setSubView("main")} />}

        {/* SUBVIEW: ACCOUNT PREFERENCES */}
        {subView === "preferences" && (
          <div className="scraypr-glass-card rounded-3xl p-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Display Username
              </label>
              <input
                type="text"
                value={editingUsername}
                onChange={(e) => setEditingUsername(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl scraypr-input text-xs text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Preferred Odds Format
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    "Decimal (1.62)",
                    "Fractional (5/8)",
                    "American (-160)",
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setOddsFormat(fmt)}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold border cursor-pointer ${
                      oddsFormat === fmt
                        ? "bg-cyan-500/20 border-cyan-400 text-white"
                        : "bg-[var(--sf-panel)] border-white/10 text-slate-400"
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Match Timezone
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(["BST (London)", "UTC", "EST (NY)"] as const).map((tz) => (
                  <button
                    key={tz}
                    type="button"
                    onClick={() => setTimezone(tz)}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold border cursor-pointer ${
                      timezone === tz
                        ? "bg-purple-500/20 border-purple-400 text-white"
                        : "bg-[var(--sf-panel)] border-white/10 text-slate-400"
                    }`}
                  >
                    {tz}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                await onUpdateUser({ username: editingUsername });
                setSavedNotice(true);
                setTimeout(() => setSavedNotice(false), 3000);
              }}
              className="w-full py-3 rounded-2xl text-xs font-bold text-white scraypr-btn-gradient cursor-pointer"
            >
              Save Preferences
            </button>

            {savedNotice && (
              <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center gap-2 text-xs text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>Account preferences saved to PostgreSQL.</span>
              </div>
            )}
          </div>
        )}

        {/* SUBVIEW: HELP & SUPPORT */}
        {subView === "help" && (
          <div className="space-y-4">
            <div className="scraypr-glass-card rounded-3xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">
                Frequently Asked Questions
              </h3>
              <div className="space-y-2 text-xs">
                <div className="p-3 rounded-2xl bg-[var(--sf-panel)]">
                  <p className="font-bold text-cyan-300">
                    How are Home Win / Draw / Away percentages calculated?
                  </p>
                  <p className="mt-1 text-slate-300">
                    Sportykit reads live bookmaker prices, removes the bookmaker&apos;s margin, and cross-checks the 1X2, double-chance, draw-no-bet, handicap and goals markets against each other. Where they agree, confidence is higher. These are estimates, not guarantees.
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-[var(--sf-panel)]">
                  <p className="font-bold text-cyan-300">
                    Where do fixtures and live scores come from?
                  </p>
                  <p className="mt-1 text-slate-300">
                    From live football data feeds. Kick-off times, scores and results refresh automatically while the app is open. If a feed is unreachable the app says so instead of showing stale numbers as live.
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-[var(--sf-panel)]">
                  <p className="font-bold text-cyan-300">
                    Where can I access predictor Chat?
                  </p>
                  <p className="mt-1 text-slate-300">
                    Chat is a dedicated tab in the bottom navigation bar. You can switch between the Matchday Lounge and direct predictor conversations anytime.
                  </p>
                </div>
              </div>
            </div>

            {/* Support runs through Telegram until an inbox exists — a form that
                only pretended to send was removed. */}
            <TelegramCard />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col pb-24 px-4 pt-4 space-y-5">
      <h1 className="text-xl font-extrabold text-white tracking-tight">
        My Account
      </h1>

      {/* Profile hero: avatar upload + the permanent user code */}
      <ProfileHero
        username={user.username}
        email={user.email}
        fullName={user.fullName}
        membershipTier={user.membershipTier}
        userCode={user.userCode}
        avatarUrl={user.avatarUrl}
        onAvatarChanged={(url) => onUpdateUser({ avatarUrl: url })}
      />

      {/* INVITE A FRIEND — the first thing under the profile, opening its own
          pane. A player who cannot see the link cannot share it. */}
      <button
        type="button"
        onClick={() => setSubView("invite")}
        className="w-full flex items-center gap-3 rounded-2xl border border-[var(--sf-accent)]/40 bg-[var(--sf-accent)]/[0.10] px-4 py-3.5 cursor-pointer"
      >
        <Gift className="h-5 w-5 shrink-0 text-[var(--sf-accent)]" />
        <span className="min-w-0 flex-1 text-left">
          <span className="block text-[13px] font-extrabold text-white">Invite a friend</span>
          <span className="block text-[10.5px] text-slate-300">
            Earn {REFERRAL_COINS.toLocaleString()} coins each time a friend joins
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--sf-accent)]" />
      </button>

      {/* Telegram: where match updates are dropped. */}
      <TelegramCard variant="banner" />

      {/* Menu List matching Reference Screenshot + Full Requirements */}
      <div className="space-y-2.5">
        {[
          {
            id: "predictions",
            label: "My Predictions",
            badge: `${predictions.length}`,
            icon: ClipboardList,
            action: () => setSubView("predictions"),
          },
          {
            id: "saved",
            label: "Saved Matches",
            badge: `${savedMatchIds.length}`,
            icon: Bookmark,
            action: () => setSubView("saved"),
          },
          {
            id: "booking-slips",
            label: "Booking Slips",
            badge: savedSlipCount > 0 ? `${savedSlipCount}` : "New",
            icon: Ticket,
            action: () => onOpenBookingSlip?.(),
          },
          {
            id: "rewards",
            label: "Rewards & Payouts",
            badge: null,
            icon: Coins,
            action: () => setSubView("rewards"),
          },
          {
            id: "wallet",
            label: "My Wallet",
            badge: `${livePoints.toLocaleString()} PTS`,
            icon: Wallet,
            action: () => setSubView("wallet"),
          },
          {
            id: "notifications",
            label: "Notifications",
            badge: unreadNotices > 0 ? String(unreadNotices) : null,
            icon: Bell,
            action: () => {
              setSubView("notifications");
              onMarkNoticesRead?.();
            },
          },
          {
            id: "preferences",
            label: "Account Preferences",
            badge: null,
            icon: Sliders,
            action: () => setSubView("preferences"),
          },
          ...(install.show
            ? [
                {
                  id: "download",
                  label: install.label,
                  badge: install.badge as string | null,
                  icon: Download,
                  action: () => onDownloadApp?.(),
                },
              ]
            : []),
          ...(isAdmin && onOpenAdmin
            ? [
                {
                  id: "admin",
                  label: "Stream servers (admin)",
                  badge: "Admin" as string | null,
                  icon: Radio,
                  action: onOpenAdmin,
                },
              ]
            : []),
          {
            id: "settings",
            label: "Settings",
            badge: null,
            icon: Settings,
            action: onOpenSettings,
          },
          {
            id: "support",
            label: "Support Sportykit",
            badge: "Donate",
            icon: HeartHandshake,
            action: () => onOpenSupport?.(),
          },
          {
            id: "explore",
            label: "Explore",
            badge: "News & clubs",
            icon: Compass,
            action: () => onOpenExplore?.(),
          },
          {
            id: "help",
            label: "Help & Support",
            badge: null,
            icon: HelpCircle,
            action: () => setSubView("help"),
          },
        ].map((item) => {
          const IconComponent = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.action}
              className="w-full px-4 py-3.5 rounded-2xl scraypr-glass-card hover:border-cyan-400/40 flex items-center justify-between transition-all cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <IconComponent className="w-5 h-5 text-cyan-300" />
                <span className="text-sm font-semibold text-white">
                  {item.label}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {item.badge && (
                  <span className="px-2 py-0.5 rounded-full bg-blue-500/20 border border-cyan-400/30 text-[11px] font-bold text-cyan-200">
                    {item.badge}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </div>
            </button>
          );
        })}

        {/* Logout Row */}
        <button
          type="button"
          onClick={onLogout}
          className="w-full px-4 py-3.5 rounded-2xl scraypr-glass-card hover:border-red-400/40 flex items-center justify-between transition-all cursor-pointer"
        >
          <div className="flex items-center gap-3.5">
            <LogOut className="w-5 h-5 text-red-400" />
            <span className="text-sm font-bold text-red-400">Logout</span>
          </div>
          <ChevronRight className="w-4 h-4 text-red-400/70" />
        </button>
      </div>
    </div>
  );
}

export function SettingsView({
  user,
  onUpdateUser,
  onBackToAccount,
  onOpenSupport,
  contributor = false,
}: {
  user: UserProfile;
  onUpdateUser: (patch: Partial<UserProfile>) => Promise<void>;
  onBackToAccount: () => void;
  /** Opens the support / contribution card. */
  onOpenSupport?: () => void;
  /** Confirmed contributor: the row says so instead of asking again. */
  contributor?: boolean;
}) {
  const [activeModal, setActiveModal] = useState<
    null | "language" | "privacy" | "terms" | "about" | "password"
  >(null);

  /* Changing the password from inside the app. Until now the only way was the
     emailed recovery link, which is no help to someone who was handed a
     temporary password and told to pick their own. */
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNext, setPwNext] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNote, setPwNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function changePassword() {
    setPwNote(null);
    if (pwNext.length < 8) {
      setPwNote({ ok: false, text: "Your new password needs at least 8 characters." });
      return;
    }
    if (pwNext !== pwConfirm) {
      setPwNote({ ok: false, text: "The two new passwords do not match." });
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "change_password", currentPassword: pwCurrent, newPassword: pwNext }),
      });
      const data = await res.json();
      if (res.ok && data.status === "ok") {
        setPwNote({ ok: true, text: data.message ?? "Password changed." });
        setPwCurrent("");
        setPwNext("");
        setPwConfirm("");
      } else {
        setPwNote({ ok: false, text: data.message ?? "Could not change that password." });
      }
    } catch {
      setPwNote({ ok: false, text: "Network error. Please try again." });
    } finally {
      setPwBusy(false);
    }
  }


  const languages = ["English", "Español", "Français", "Deutsch"];

  return (
    <div className="flex flex-col pb-24 px-4 pt-4 space-y-5">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToAccount}
          className="w-10 h-10 rounded-xl scraypr-glass-pill flex items-center justify-center text-slate-200 hover:text-white cursor-pointer"
          aria-label="Back to Account"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-extrabold text-white tracking-tight">
          Settings
        </h1>
        <div className="w-10" />
      </div>

      {/* Toggle Switches Group (Matches Reference Screenshot) */}
      <div className="space-y-2.5">
        {[
          {
            key: "pushNotifications" as const,
            label: "Push Notifications",
            icon: Bell,
            value: user.pushNotifications,
          },
          {
            key: "soundAlerts" as const,
            label: "Sound Alerts",
            icon: Volume2,
            value: user.soundAlerts,
          },
          {
            key: "darkMode" as const,
            label: "Dark Mode",
            icon: Moon,
            value: user.darkMode,
          },
        ].map((item) => {
          const IconComp = item.icon;
          return (
            <div
              key={item.key}
              className="px-4 py-3.5 rounded-2xl scraypr-glass-card flex items-center justify-between"
            >
              <div className="flex items-center gap-3.5">
                <IconComp className="h-4 w-4 text-[var(--sf-muted)]" />
                <span className="text-[13px] font-medium text-[var(--sf-ink)]">
                  {item.label}
                </span>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={item.value}
                onClick={() => onUpdateUser({ [item.key]: !item.value })}
                className={`flex h-[22px] w-[38px] items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                  item.value
                    ? "bg-[var(--sf-accent)] justify-end"
                    : "bg-[var(--sf-line2)] justify-start"
                }`}
              >
                <span className="h-[18px] w-[18px] rounded-full bg-[var(--sf-panel)] shadow-sm" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Navigation & Legal Info Rows (Matches Reference Screenshot) */}
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={() => setActiveModal("language")}
          className="w-full px-4 py-3.5 rounded-2xl scraypr-glass-card hover:border-cyan-400/40 flex items-center justify-between cursor-pointer"
        >
          <div className="flex items-center gap-3.5">
            <Globe className="w-5 h-5 text-cyan-300" />
            <span className="text-sm font-semibold text-white">Language</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
            <span>{user.language || "English"}</span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </div>
        </button>

        {/* Delivery channel for match updates while browser push is not available. */}
        <a
          href={TELEGRAM_CHANNEL_URL}
          {...EXTERNAL_LINK_PROPS}
          className="w-full px-4 py-3.5 rounded-2xl scraypr-glass-card hover:border-sky-400/50 flex items-center justify-between cursor-pointer"
        >
          <div className="flex items-center gap-3.5">
            <Send className="w-5 h-5 text-sky-300" />
            <div className="text-left">
              <span className="block text-sm font-semibold text-white">
                Telegram updates
              </span>
              <span className="block text-[10.5px] text-slate-400">
                Join the channel for match updates
              </span>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </a>

        {/* Supporting the work lives here too: it is a setting, not an advert. */}
        <button
          type="button"
          onClick={() => onOpenSupport?.()}
          className="w-full px-4 py-3.5 rounded-2xl scraypr-glass-card hover:border-[var(--sf-accent)] flex items-center justify-between cursor-pointer"
        >
          <div className="flex items-center gap-3.5">
            <HeartHandshake className="w-5 h-5 text-[var(--sf-accent)]" />
            <div className="text-left">
              <span className="block text-sm font-semibold text-white">Support Sportykit</span>
              <span className="block text-[10.5px] text-slate-400">
                {contributor ? "You are a confirmed contributor — thank you" : "Contribute to the work, or check your status"}
              </span>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => {
            setPwNote(null);
            setActiveModal("password");
          }}
          className="w-full px-4 py-3.5 rounded-2xl scraypr-glass-card hover:border-[var(--sf-accent-line)] flex items-center justify-between cursor-pointer"
        >
          <div className="flex items-center gap-3.5">
            <Lock className="w-5 h-5 text-[var(--sf-accent)]" />
            <div className="text-left">
              <span className="block text-sm font-semibold text-[var(--sf-ink)]">Change password</span>
              <span className="block text-[10.5px] text-[var(--sf-quiet)]">
                Pick something only you know
              </span>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--sf-quiet)]" />
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("privacy")}
          className="w-full px-4 py-3.5 rounded-2xl scraypr-glass-card hover:border-cyan-400/40 flex items-center justify-between cursor-pointer"
        >
          <div className="flex items-center gap-3.5">
            <ShieldCheck className="w-5 h-5 text-cyan-300" />
            <span className="text-sm font-semibold text-white">
              Privacy Policy
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("terms")}
          className="w-full px-4 py-3.5 rounded-2xl scraypr-glass-card hover:border-cyan-400/40 flex items-center justify-between cursor-pointer"
        >
          <div className="flex items-center gap-3.5">
            <FileText className="w-5 h-5 text-cyan-300" />
            <span className="text-sm font-semibold text-white">
              Terms of Service
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("about")}
          className="w-full px-4 py-3.5 rounded-2xl scraypr-glass-card hover:border-cyan-400/40 flex items-center justify-between cursor-pointer"
        >
          <div className="flex items-center gap-3.5">
            <Info className="w-5 h-5 text-cyan-300" />
            <span className="text-sm font-semibold text-white">
              About Sportykit
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </div>

      {/* Modal for Language / Privacy / Terms / About Sportykit */}
      {activeModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl scraypr-glass-card p-6 border border-cyan-400/30 space-y-4">
            {activeModal === "language" && (
              <>
                <h3 className="text-base font-bold text-white">
                  Select Application Language
                </h3>
                <div className="space-y-2">
                  {languages.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={async () => {
                        await onUpdateUser({ language: lang });
                        setActiveModal(null);
                      }}
                      className={`w-full px-4 py-3 rounded-xl text-left text-xs font-bold flex items-center justify-between cursor-pointer ${
                        user.language === lang
                          ? "bg-cyan-500/20 border border-cyan-400 text-white"
                          : "bg-[var(--sf-panel)] text-slate-300 hover:text-white"
                      }`}
                    >
                      <span>{lang}</span>
                      {user.language === lang && (
                        <CheckCircle2 className="w-4 h-4 text-cyan-400" />
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}

            {activeModal === "password" && (
              <div className="space-y-3">
                <h3 className="text-lg font-bold text-[var(--sf-ink)]">Change password</h3>
                <div className="space-y-2">
                  {[
                    { label: "Current password", value: pwCurrent, set: setPwCurrent, auto: "current-password" },
                    { label: "New password", value: pwNext, set: setPwNext, auto: "new-password" },
                    { label: "New password again", value: pwConfirm, set: setPwConfirm, auto: "new-password" },
                  ].map((field) => (
                    <label key={field.label} className="block">
                      <span className="mb-1 block text-[11px] font-semibold text-[var(--sf-quiet)]">
                        {field.label}
                      </span>
                      <input
                        type="password"
                        autoComplete={field.auto}
                        value={field.value}
                        onChange={(e) => field.set(e.target.value)}
                        className="w-full rounded-xl border border-[var(--sf-line)] bg-[var(--sf-panel)] px-3 py-2.5 text-[13px] text-[var(--sf-ink)] focus:outline-none focus:border-[var(--sf-accent-line)]"
                      />
                    </label>
                  ))}
                </div>
                {pwNote && (
                  <p
                    className={`rounded-xl px-3 py-2 text-[11.5px] ${
                      pwNote.ok
                        ? "bg-emerald-500/10 text-emerald-300"
                        : "bg-red-500/10 text-red-300"
                    }`}
                  >
                    {pwNote.text}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void changePassword()}
                  disabled={pwBusy || !pwCurrent || !pwNext}
                  className="scraypr-btn-gradient grid h-10 w-full place-items-center rounded-xl text-[12.5px] font-bold disabled:opacity-60 cursor-pointer"
                >
                  {pwBusy ? "Saving…" : "Change password"}
                </button>
              </div>
            )}

            {activeModal === "privacy" && (
              <>
                <h3 className="text-base font-bold text-white">
                  Sportykit Privacy Policy
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Sportykit stores your account (name, email, hashed password), your saved matches, slips and
                  predictions, and — to run the service and keep it safe — the country, region and city derived
                  from your IP address, which is deleted after the retention window. We do not sell your data or
                  share it with advertisers.
                </p>
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-block text-[11.5px] font-bold text-cyan-300 underline"
                >
                  Read the full privacy page →
                </a>
              </>
            )}

            {activeModal === "terms" && (
              <>
                <h3 className="text-base font-bold text-white">
                  Sportykit Terms of Service
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Sportykit (Predict • Win • Enjoy) is analytical football software, not a bookmaker. Every percentage is a
                  model estimate. Booking codes are real and come from SportyBet, but the decision to bet is yours alone.
                  The full terms also explain what we measure about booking codes — for improvement and give-aways, never
                  to use against you.
                </p>
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-block text-[11.5px] font-bold text-cyan-300 underline"
                >
                  Read the full terms &amp; policy →
                </a>
              </>
            )}

            {activeModal === "about" && (
              <>
                <div className="flex items-center gap-3">
                  <SportykitLogo size={42} />
                  <div>
                    <h3 className="text-base font-extrabold text-white">
                      {APP_NAME} v{APP_VERSION}
                    </h3>
                    <p className="text-xs text-cyan-300">
                      {APP_TAGLINE}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Your Ultimate Sports Prediction Companion covering Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, and UEFA Champions League.
                </p>
                {/* Marquee facts, not an engineering changelog: what a person
                    opening "About" actually wants to know. The build-audit notes
                    that used to live here belonged in the repo, not on screen. */}
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 p-3 rounded-2xl bg-[var(--sf-panel)] border border-[var(--sf-line)] text-[11.5px]">
                  <dt className="text-slate-500">Version</dt>
                  <dd className="text-slate-200 font-semibold">{APP_VERSION}</dd>
                  <dt className="text-slate-500">Platform</dt>
                  <dd className="text-slate-200">Web · Android</dd>
                  <dt className="text-slate-500">Odds</dt>
                  <dd className="text-slate-200">Live SportyBet markets</dd>
                  <dt className="text-slate-500">Coverage</dt>
                  <dd className="text-slate-200">EPL, LaLiga, Serie A, Bundesliga, Ligue 1, UCL</dd>
                </dl>
                <div className="flex items-center gap-3 text-[11.5px]">
                  <a href="/terms" className="font-bold text-[var(--sf-accent)] underline">Terms</a>
                  <a href="/terms#privacy" className="font-bold text-[var(--sf-accent)] underline">Privacy</a>
                  <span className="flex items-center gap-1 text-[var(--sf-quiet)]">
                    Built by <RielosSignature />
                  </span>
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="w-full py-2.5 rounded-xl text-xs font-bold text-white scraypr-btn-gradient cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Your invite link.
 *
 * The code lives on the server, so this only ever displays what it is given: a
 * link, how many friends joined on it, and what that has earned. Copying is done
 * with the clipboard API and falls back to selecting the text.
 */
function InviteCard({ referralCoins = REFERRAL_COINS }: { referralCoins?: number } = {}) {
  const [invite, setInvite] = React.useState<{
    url: string;
    code: string;
    joined: number;
    coinsEarned: number;
    coinsPerFriend: number;
  } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch("/api/invite", { cache: "no-store" });
        const data = (await res.json()) as Record<string, unknown>;
        if (!alive) return;
        if (data.status !== "ok") {
          setError(String(data.message ?? "Could not load your invite link."));
          return;
        }
        setInvite({
          url: String(data.url ?? ""),
          code: String(data.code ?? ""),
          joined: Number(data.joined ?? 0),
          coinsEarned: Number(data.coinsEarned ?? 0),
          coinsPerFriend: Number(data.coinsPerFriend ?? referralCoins),
        });
      } catch {
        if (alive) setError("Could not load your invite link.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [referralCoins]);

  const copy = async () => {
    if (!invite?.url) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy the link from the box below.");
    }
  };

  const share = async () => {
    if (!invite?.url) return;
    const text = `Join me on Sportykit — sign up with my link and we both get coins. ${invite.url}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: "Sportykit", text, url: invite.url });
        return;
      } catch {
        /* they closed the sheet — the link is still below */
      }
    }
    void copy();
  };

  return (
    <div className="scraypr-glass-card rounded-3xl p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Gift className="h-4 w-4 text-[var(--sf-accent)]" />
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
          Invite a friend
        </h3>
      </div>
      <p className="text-[11.5px] leading-relaxed text-slate-400">
        Send your link. When a friend signs up on it you earn{" "}
        <span className="font-bold text-emerald-300">
          {(invite?.coinsPerFriend ?? referralCoins).toLocaleString()} coins
        </span>
        , and they start with {WELCOME_COINS}. Keep your points and use them on bets.
      </p>

      {error && <p className="text-[11px] text-rose-300">{error}</p>}

      <div className="flex items-center gap-2">
        <input
          readOnly
          value={invite?.url ?? "Building your link…"}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 rounded-xl border border-white/12 bg-black/25 px-3 py-2 text-[11.5px] text-slate-200"
        />
        <button
          type="button"
          onClick={() => void copy()}
          className="shrink-0 rounded-xl bg-[var(--sf-accent)] px-3 py-2 text-[11.5px] font-bold text-[var(--sf-ink)] cursor-pointer"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px]">
        <button
          type="button"
          onClick={() => void share()}
          className="font-bold text-cyan-300 cursor-pointer"
        >
          Share on WhatsApp
        </button>
        <span className="text-slate-400">
          {invite
            ? `${invite.joined} joined · ${invite.coinsEarned.toLocaleString()} coins earned`
            : "—"}
        </span>
      </div>
    </div>
  );
}
