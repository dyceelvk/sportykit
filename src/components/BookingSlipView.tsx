"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Info,
  Loader2,
  Lock,
  Plus,
  Scissors,
  Share2,
  SlidersHorizontal,
  Ticket,
  Trash2,
  TrendingUp,
  Radio,
  TriangleAlert,
  FileText,
  RotateCcw,
  Gauge,
  Lightbulb,
} from "lucide-react";
import { SportykitLogo } from "./SportykitGraphics";
import { TeamLogo } from "./TeamLogo";
import { useFixtures } from "@/lib/use-fixtures";
import type { Fixture } from "@/lib/football/types";
import { bookableLeg } from "@/lib/football/slip";
import { dayLabel, kickoffTime } from "@/lib/football/client";
import { toPriceable } from "@/lib/match-registry";
import {
  MARKET_BY_ID,
  SELECTION_MARKETS,
  SelectionMarketId,
  formatAmount,
  formatOdds,
  marketOffersForMatch,
  riskBandClasses,
} from "@/lib/booking-slip";
import { SlipAnalysis, SlipSelectionAnalysis } from "@/lib/booking-analysis";
import {
  BookingSlipController,
  LiveLegMeta,
  SavedSlip,
} from "@/lib/use-booking-slip";
import { LiveFixturesPanel } from "./LiveFixturesPanel";
import { PredictForMe } from "./PredictForMe";
import { track } from "@/lib/use-tracking";

type SlipTab = "live" | "builder" | "saved" | "code";

export function BookingSlipView({
  slip,
  onBack,
  onOpenFixtures,
  onOpenMatch,
  showToast,
}: {
  slip: BookingSlipController;
  /** @deprecated the Slip has no back button any more; kept for call-site compatibility. */
  onBack?: () => void;
  onOpenFixtures: () => void;
  onOpenMatch: (match: Fixture) => void;
  showToast: (message: string) => void;
}) {
  const [tab, setTab] = useState<SlipTab>("builder");
  const [leagueFilter, setLeagueFilter] = useState<string>("all");
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);

  const {
    legs,
    stake,
    setStake,
    analysis,
    toggleMarket,
    removeLeg,
    clear,
    savedSlips,
    savedLoading,
    savedError,
    loadSaved,
    saveSlip,
    duplicateSlip,
    deleteSlip,
    renameSlip,
    reopenSlip,
    live,
    liveLegCount,
    bookingLegs,
    selectLiveMarket,
  } = slip;

  const [serverAnalysis, setServerAnalysis] = useState<SlipAnalysis | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busySlipId, setBusySlipId] = useState<number | null>(null);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [recheck, setRecheck] = useState<{
    before: { odds: number; chance: number; legs: number };
    after: { odds: number; chance: number; legs: number };
    at: number;
  } | null>(null);
  const [bookingState, setBookingState] = useState<
    | { status: "idle" }
    | { status: "working" }
    | { status: "done"; code: string; shareUrl: string; expiresAt: number; legs: number }
    | { status: "error"; message: string; hint?: string }
  >({ status: "idle" });

  const liveSelectionMap = useMemo(() => {
    const map: Record<string, SelectionMarketId> = {};
    for (const leg of legs) {
      if (live[leg.matchId]) map[leg.matchId] = leg.market;
    }
    return map;
  }, [legs, live]);

  const shownAnalysis = serverAnalysis ?? analysis;

  // Everything you can actually book right now, straight from the live board.
  const { fixtures: boardFixtures, byId } = useFixtures();
  const bookable = useMemo(
    () =>
      boardFixtures
        .filter((f) => f.bookable && f.prices && f.forecast)
        .sort((a, b) => a.kickoff.localeCompare(b.kickoff)),
    [boardFixtures]
  );

  const leagues = useMemo(() => {
    const seen = new Map<string, { name: string; priority: number }>();
    bookable.forEach((f) => seen.set(f.league.id, { name: f.league.name, priority: f.league.priority }));
    return Array.from(seen.entries())
      .sort((a, b) => a[1].priority - b[1].priority || a[1].name.localeCompare(b[1].name))
      .map(([id, v]) => [id, v.name] as [string, string]);
  }, [bookable]);

  const visibleMatches = useMemo(
    () => (leagueFilter === "all" ? bookable : bookable.filter((f) => f.league.id === leagueFilter)),
    [bookable, leagueFilter]
  );

  /** The clearest favourites on the board — a starting point, not a guarantee. */
  const modelPicks = useMemo(
    () =>
      bookable
        .map((f) => {
          const fc = f.forecast!;
          const best =
            fc.home >= fc.draw && fc.home >= fc.away
              ? { market: "HOME_WIN" as SelectionMarketId, pct: fc.home }
              : fc.away >= fc.draw
              ? { market: "AWAY_WIN" as SelectionMarketId, pct: fc.away }
              : { market: "DRAW" as SelectionMarketId, pct: fc.draw };
          const leg = bookableLeg(f, best.market);
          return leg && leg.odds >= 1.2 ? { fixture: f, leg, market: best.market, pct: best.pct } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.pct - a.pct)
        .slice(0, 3),
    [bookable]
  );

  const legMatchIds = new Set(legs.map((l) => l.matchId));

  /**
   * Runs the real analysis (server prices, server model) and hands back what it
   * produced so callers — Analyse, Drop-a-leg, Recheck — can compare.
   */
  async function runAnalyse(): Promise<SlipAnalysis | null> {
    if (legs.length === 0) return null;
    setAnalysing(true);
    try {
      const res = await fetch("/api/booking-slips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "analyse", selections: legs, stake }),
      });
      const data = await res.json();
      if (data.status === "ok" && data.analysis) {
        setServerAnalysis(data.analysis);
        setShowAnalysis(true);
        return data.analysis as SlipAnalysis;
      }
      setServerAnalysis(null);
      setShowAnalysis(true);
      return analysis;
    } catch {
      setServerAnalysis(null);
      setShowAnalysis(true);
      return analysis;
    } finally {
      setAnalysing(false);
    }
  }

  async function handleAnalyse() {
    if (legs.length === 0) {
      showToast("Add at least one selection to analyse your slip.");
      return;
    }
    await runAnalyse();
    showToast("Analysed from live bookmaker prices.");
  }

  /** One place that talks to SportyBet, so the button and Recheck agree. */
  async function generateCode(quiet = false): Promise<boolean> {
    setBookingState({ status: "working" });
    try {
      const res = await fetch("/api/booking-slips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate_booking_code", legs: bookingLegs }),
      });
      const data = await res.json();
      if (data.status === "ok" && data.booking?.code) {
        setBookingState({
          status: "done",
          code: data.booking.code,
          shareUrl: data.booking.shareUrl,
          expiresAt: data.booking.expiresAt,
          legs: data.booking.legs?.length ?? liveLegCount,
        });
        track("code_generated", `${data.booking.legs?.length ?? liveLegCount} picks`);
        if (!quiet) showToast("Booking code issued by SportyBet.");
        return true;
      }
      setBookingState({
        status: "error",
        message: data.message || "Could not create a booking code.",
        hint: data.hint,
      });
      return false;
    } catch {
      setBookingState({ status: "error", message: "Network error while contacting SportyBet." });
      return false;
    }
  }

  /**
   * Recheck: re-price every leg, re-run the model, then mint a fresh code — and
   * say what changed. This is the button the user presses when a price moves or
   * a leg goes sour, so nothing stale is ever booked.
   */
  async function handleRecheck() {
    if (legs.length === 0) return;
    setRechecking(true);
    const before = shownAnalysis;
    const after = await runAnalyse();
    const generated = liveLegCount > 0 ? await generateCode(true) : false;
    if (after) {
      setRecheck({
        before: {
          odds: before.totalOdds,
          chance: before.combinedProbability,
          legs: before.selectionCount,
        },
        after: {
          odds: after.totalOdds,
          chance: after.combinedProbability,
          legs: after.selectionCount,
        },
        at: Date.now(),
      });
    }
    setRechecking(false);
    showToast(
      generated
        ? "Rechecked — fresh prices, new code."
        : "Rechecked the slip against the current board."
    );
  }

  async function handleSave() {
    if (legs.length === 0) {
      showToast("Add selections before saving.");
      return;
    }
    setSaving(true);
    try {
      const saved = await saveSlip();
      setServerAnalysis(null);
      showToast(`Slip ${saved.reference} saved.`);
      track("slip_saved", saved.reference);
      setTab("saved");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not save the slip.");
    } finally {
      setSaving(false);
    }
  }

  /** Save-then-share so a shareable URL always exists for the slip. */
  async function handleShareCurrent() {
    if (legs.length === 0) {
      showToast("Add selections before sharing.");
      return;
    }
    try {
      const saved = await saveSlip();
      const url = `${window.location.origin}/slip/${saved.shareToken}`;
      const text = buildShareText(saved);
      await performShare(url, text);
      showToast("Share link ready.");
      setTab("saved");
      // Sharing a slip is not a task in the ledger. The points come from
      // generating a real booking code, which the server awards by itself.
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Could not share the slip."
      );
    }
  }

  async function performShare(url: string, text: string) {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: "Sportykit Booking Slip", text, url });
        return;
      } catch {
        // User dismissed the native sheet — fall through to clipboard.
      }
    }
    const payload = `${text}\n\n${url}`;
    try {
      await navigator.clipboard.writeText(payload);
    } catch {
      window.prompt("Copy this share link:", url);
    }
  }

  function buildShareText(s: SavedSlip): string {
    const lines = s.selections.map(
      (sel, i) =>
        `${i + 1}. ${sel.homeTeam} vs ${sel.awayTeam} — ${sel.marketLabel} @ ${formatOdds(sel.odds)}`
    );
    return [
      `${s.title} • Sportykit Booking Slip`,
      `Ref ${s.reference}`,
      ...lines,
      `Selections: ${s.selectionCount} • Combined odds: ${formatOdds(s.totalOdds)}`,
      `Stake ${formatAmount(s.stake)} → Returns ${formatAmount(s.potentialReturn)}`,
      `Estimated hit chance ${s.combinedProbability}% (${s.riskBand} risk)`,
      `Predict • Win • Enjoy`,
    ].join("\n");
  }

  const risk = riskBandClasses(shownAnalysis.riskBand);

  return (
    <div className="flex flex-col pb-24 px-4 pt-4 space-y-4">
      {/* Tabs */}
      <div className="grid grid-cols-4 gap-1 rounded-lg border border-[var(--sf-line)] bg-[var(--sf-field)] p-1">
        {(
          [
            { id: "live", label: "Add", icon: Radio },
            { id: "builder", label: "My board", icon: Plus },
            { id: "saved", label: `Saved${savedSlips.length ? ` (${savedSlips.length})` : ""}`, icon: FileText },
            { id: "code", label: "Code", icon: Lock },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-[var(--sf-raise)] text-[var(--sf-ink)] ring-1 ring-inset ring-[var(--sf-line2)]"
                  : "text-[var(--sf-muted)] hover:text-[var(--sf-ink)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ============================== LIVE TAB ============================== */}
      {tab === "live" && (
        <div className="space-y-3">
          <div className="p-3 rounded-2xl bg-gradient-to-r from-emerald-500/10 to-cyan-500/10 border border-emerald-400/25">
            <p className="text-[11px] leading-relaxed text-slate-200">
              <strong className="text-emerald-300">Real fixtures, real odds.</strong>{" "}
              Selections made here use SportyBet&apos;s live prices and can
              generate a genuine booking code.
            </p>
          </div>

          <LiveFixturesPanel
            selected={liveSelectionMap}
            onSelect={(meta, market) => {
              const wasSelected = liveSelectionMap[meta.eventId] === market;
              selectLiveMarket(meta, market);
              showToast(
                wasSelected
                  ? "Removed from slip"
                  : `${meta.marketLabel} added — ${formatOdds(meta.odds)}`
              );
            }}
            showToast={showToast}
          />

          {liveLegCount > 0 && (
            <button
              type="button"
              onClick={() => setTab("builder")}
              className="w-full py-3 rounded-2xl font-bold text-sm text-white scraypr-btn-gradient cursor-pointer"
            >
              Review board ({liveLegCount} live pick
              {liveLegCount === 1 ? "" : "s"}) →
            </button>
          )}
        </div>
      )}

      {/* ============================== BUILD TAB ============================== */}
      {tab === "builder" && (
        <div className="space-y-4">
          {/* Sportykit's own research pass — one press and it reads the unplayed
              fixtures, then puts its picks on the board itself. */}
          <PredictForMe slip={slip} showToast={showToast} />

          {/* Picks + analysis first: what you selected, what the model says, and
              the button that turns it into a code. The market list follows. */}
          <SlipSummaryCard
            analysis={shownAnalysis}
            stake={stake}
            onStakeChange={setStake}
            onRemove={removeLeg}
            onClear={() => {
              clear();
              setServerAnalysis(null);
              setShowAnalysis(false);
              showToast("Slip cleared.");
            }}
            onAnalyse={handleAnalyse}
            onRecheck={handleRecheck}
            onSave={handleSave}
            onShare={handleShareCurrent}
            analysing={analysing}
            saving={saving}
            showAnalysis={showAnalysis}
            onToggleAnalysis={() => setShowAnalysis((v) => !v)}
            hasConflicts={shownAnalysis.conflicts.length > 0}
            conflicts={shownAnalysis.conflicts}
            liveLegCount={liveLegCount}
            onOpenCodeTab={() => setTab("code")}
            onOpenPick={(matchId) => {
              // Every pick on the board opens its match: the read, the numbers,
              // the prediction and the reason behind it.
              const fixture = byId(matchId);
              if (fixture) onOpenMatch(fixture);
              else showToast("That match has finished — its page is no longer on the board.");
            }}
          />

          {/* Empty state */}
          {legs.length === 0 && (
            <div className="scraypr-glass-card rounded-3xl p-6 text-center space-y-3 border border-cyan-400/25">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
                <Ticket className="w-6 h-6 text-cyan-300" />
              </div>
              <p className="text-sm font-bold text-white">Your slip is empty</p>
              <p className="text-xs text-slate-300 leading-relaxed">
                Tap any market below to add a pick. One pick per match, or let
                Sportykit pick for you above.
              </p>
              <button
                type="button"
                onClick={onOpenFixtures}
                className="w-full py-2.5 rounded-2xl text-xs font-bold text-white scraypr-btn-gradient cursor-pointer"
              >
                Browse all fixtures
              </button>
            </div>
          )}

          {/* Model start points — only when slip is empty */}
          {legs.length === 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-cyan-400" />
                <h2 className="text-xs font-extrabold text-white">
                  Clearest favourites on the board
                </h2>
              </div>
              <div className="space-y-2">
                {modelPicks.length === 0 && (
                  <p className="text-[11px] text-slate-400">
                    No priced matches on the board right now — check back closer to kick-off.
                  </p>
                )}
                {modelPicks.map(({ fixture: f, leg, market, pct }) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      selectLiveMarket(leg, market);
                      showToast(`${leg.marketLabel} added — ${formatOdds(leg.odds)}`);
                    }}
                    className="w-full p-3 rounded-2xl scraypr-glass-card flex items-center justify-between gap-2 text-left hover:border-cyan-400/50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamLogo team={f.home} size={28} />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {f.home.short} vs {f.away.short}
                        </div>
                        <div className="text-[10px] text-cyan-300">
                          {leg.marketLabel} • {pct}% implied
                        </div>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold text-white shrink-0">
                      {formatOdds(leg.odds)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* League filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLeagueFilter("all")}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                leagueFilter === "all"
                  ? "bg-cyan-500/25 text-cyan-200 border border-cyan-400/50"
                  : "bg-[var(--sf-panel)] text-slate-400"
              }`}
            >
              All Leagues
            </button>
            {leagues.map(([id, name]) => (
              <button
                key={id}
                type="button"
                onClick={() => setLeagueFilter(id)}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                  leagueFilter === id
                    ? "bg-cyan-500/25 text-cyan-200 border border-cyan-400/50"
                    : "bg-[var(--sf-panel)] text-slate-400"
                }`}
              >
                {name}
              </button>
            ))}
          </div>

          {/* Match list with market chips */}
          <div className="space-y-2.5">
            {visibleMatches.length === 0 && (
              <div className="scraypr-glass-card rounded-2xl p-5 text-center text-xs text-slate-300">
                No bookable matches right now. Prices open a day or two before kick-off.
              </div>
            )}
            {visibleMatches.slice(0, 40).map((match) => {
              const slipKey = match.sportyId ?? match.id;
              const activeLeg = legs.find((l) => l.matchId === slipKey);
              const priceable = toPriceable(match);
              const offers = priceable ? marketOffersForMatch(priceable) : [];
              const expanded = expandedMatchId === match.id || !!activeLeg;
              const chip = (offer: (typeof offers)[number]) => (
                <MarketChip
                  key={offer.market}
                  label={MARKET_BY_ID[offer.market].short}
                  odds={offer.odds}
                  available={offer.available}
                  selected={activeLeg?.market === offer.market}
                  onClick={() => {
                    const leg = bookableLeg(match, offer.market);
                    if (!leg) {
                      showToast("That price isn't available right now.");
                      return;
                    }
                    selectLiveMarket(leg, offer.market);
                  }}
                />
              );
              return (
                <div
                  key={match.id}
                  className={`rounded-2xl p-3 space-y-2.5 transition-all ${
                    activeLeg
                      ? "scraypr-glass-card border-cyan-400/55"
                      : "scraypr-glass-card hover:border-cyan-400/35"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedMatchId(expandedMatchId === match.id ? null : match.id)}
                    aria-expanded={expanded}
                    className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <TeamLogo team={match.home} size={24} />
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold text-cyan-300 uppercase tracking-wider truncate">
                          {match.league.name} • {dayLabel(match.kickoff)} {kickoffTime(match.kickoff)}
                        </div>
                        <div className="text-xs font-extrabold text-white truncate">
                          {match.home.short} vs {match.away.short}
                        </div>
                      </div>
                      <TeamLogo team={match.away} size={24} />
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {activeLeg && (
                        <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-400/40 text-[9px] font-bold text-cyan-200">
                          ADDED
                        </span>
                      )}
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-slate-400 transition-transform ${expanded ? "rotate-90" : ""}`}
                      />
                    </div>
                  </button>

                  {expanded && (
                    <>
                      <div className="grid grid-cols-3 gap-1.5">
                        {offers.filter((o) => MARKET_BY_ID[o.market]?.group === "1X2").map(chip)}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {offers.filter((o) => MARKET_BY_ID[o.market]?.group === "Goals").map(chip)}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {offers.filter((o) => MARKET_BY_ID[o.market]?.group === "Both Teams").map(chip)}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenMatch(match)}
                        className="w-full min-h-[40px] text-[11px] font-semibold text-slate-400 hover:text-cyan-300 flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Info className="w-3 h-3" />
                        Full match details
                      </button>
                    </>
                  )}
                </div>
              );
            })}
            {visibleMatches.length > 40 && (
              <p className="text-center text-[11px] text-slate-500">
                Showing the first 40 — pick a league above to narrow it down.
              </p>
            )}
          </div>

        </div>
      )}

      {/* ============================== SAVED TAB ============================== */}
      {tab === "saved" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-white">
              Saved Slips
            </h2>
            <button
              type="button"
              onClick={() => loadSaved()}
              className="text-[11px] font-semibold text-cyan-300 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Refresh
            </button>
          </div>

          {savedLoading && (
            <div className="scraypr-glass-card rounded-2xl p-6 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />
              <span className="text-xs text-slate-300">Loading saved slips…</span>
            </div>
          )}

          {savedError && !savedLoading && (
            <div className="scraypr-glass-card rounded-2xl p-4 flex items-start gap-2 border border-rose-400/40">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="text-xs text-rose-200">{savedError}</span>
            </div>
          )}

          {!savedLoading && savedSlips.length === 0 && !savedError && (
            <div className="scraypr-glass-card rounded-3xl p-6 text-center space-y-2">
              <ClipboardCheck className="w-6 h-6 text-cyan-300 mx-auto" />
              <p className="text-sm font-bold text-white">No saved slips yet</p>
              <p className="text-xs text-slate-300">
                Build a slip in the Build tab and tap Save Slip — it will appear
                here with its odds frozen at the time you saved it.
              </p>
            </div>
          )}

          {savedSlips.map((s) => (
            <SavedSlipCard
              key={s.id}
              slip={s}
              busy={busySlipId === s.id}
              onReopen={() => {
                reopenSlip(s);
                setServerAnalysis(null);
                setShowAnalysis(false);
                setTab("builder");
                showToast(`Loaded ${s.reference} into the builder.`);
              }}
              onDuplicate={async () => {
                setBusySlipId(s.id);
                try {
                  const copy = await duplicateSlip(s.id);
                  showToast(`Duplicated as ${copy.reference}.`);
                } catch (error) {
                  showToast(
                    error instanceof Error ? error.message : "Could not duplicate."
                  );
                } finally {
                  setBusySlipId(null);
                }
              }}
              onDelete={async () => {
                setBusySlipId(s.id);
                try {
                  await deleteSlip(s.id);
                  showToast(`Deleted ${s.reference}.`);
                } catch (error) {
                  showToast(
                    error instanceof Error ? error.message : "Could not delete."
                  );
                } finally {
                  setBusySlipId(null);
                }
              }}
              onRename={async (title) => {
                setBusySlipId(s.id);
                try {
                  await renameSlip(s.id, title);
                  showToast("Slip renamed.");
                } catch (error) {
                  showToast(
                    error instanceof Error ? error.message : "Could not rename."
                  );
                } finally {
                  setBusySlipId(null);
                }
              }}
              onShare={() =>
                performShare(
                  `${window.location.origin}/slip/${s.shareToken}`,
                  buildShareText(s)
                ).then(() => showToast("Share link ready."))
              }
            />
          ))}
        </div>
      )}

      {/* ============================ CODE TAB ============================ */}
      {tab === "code" && (
        <div className="space-y-3">
          <div className="space-y-3 rounded-lg border border-[var(--sf-line)] bg-[var(--sf-panel)] p-4">
            <div className="flex items-start gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--sf-line)] bg-[var(--sf-field)]">
                <Ticket className="h-3.5 w-3.5 text-[var(--sf-muted)]" />
              </div>
              <div>
                <h2 className="text-[13px] font-semibold text-[var(--sf-ink)]">
                  Generate a real SportyBet booking code
                </h2>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--sf-muted)]">
                  Sportykit sends your live selections to SportyBet and returns the
                  code SportyBet issues. The code loads in the SportyBet app so you
                  can review it and place the bet yourself — Sportykit never stakes
                  anything.
                </p>
              </div>
            </div>

            {/* Leg readiness */}
            <div className="space-y-1.5 rounded-md border border-[var(--sf-line)] bg-[var(--sf-field)] px-3 py-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--sf-quiet)]">
                  Bookable legs
                </span>
                <span
                  className={`text-[12px] font-semibold tabular-nums ${
                    liveLegCount > 0 ? "text-[var(--sf-ok)]" : "text-[var(--sf-warn)]"
                  }`}
                >
                  {liveLegCount} / {legs.length}
                </span>
              </div>
              {liveLegCount < legs.length && (
                <p className="text-[10px] leading-relaxed text-[var(--sf-warn)]">
                  {legs.length - liveLegCount} leg
                  {legs.length - liveLegCount === 1 ? "" : "s"} came from the model
                  data (Build tab) and have no SportyBet selection behind them, so
                  they cannot be booked. Add live matches in the Live tab to book
                  them.
                </p>
              )}
              {legs.length === 0 && (
                <p className="text-[10px] leading-relaxed text-[var(--sf-muted)]">
                  Your slip is empty. Add live matches first.
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={liveLegCount === 0 || bookingState.status === "working"}
              onClick={() => void generateCode()}
              className={`flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-[12.5px] font-semibold transition-colors ${
                liveLegCount === 0 || bookingState.status === "working"
                  ? "cursor-not-allowed border border-[var(--sf-line)] bg-transparent text-[var(--sf-quiet)]"
                  : "cursor-pointer bg-[var(--sf-accent)] text-[var(--sf-on-accent)] hover:bg-[var(--sf-accent-2)]"
              }`}
            >
              {bookingState.status === "working" ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Ticket className="w-4 h-4" />
              )}
              {bookingState.status === "working"
                ? "Contacting SportyBet…"
                : bookingState.status === "done"
                ? `Re-issue the code (${liveLegCount} pick${liveLegCount === 1 ? "" : "s"})`
                : `Get my booking code (${liveLegCount} pick${liveLegCount === 1 ? "" : "s"})`}
            </button>

            {/* Result: a real code */}
            {bookingState.status === "done" && (
              <div className="space-y-2.5 rounded-md border border-[var(--sf-line2)] bg-[var(--sf-field)] p-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--sf-ok)]" />
                  <span className="text-[11.5px] font-medium text-[var(--sf-ok)]">
                    Booking code issued by SportyBet
                  </span>
                </div>
                <div className="rounded-md border border-[var(--sf-line)] bg-[var(--sf-panel)] p-3 text-center">
                  <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-[var(--sf-quiet)]">
                    Booking code
                  </div>
                  <div className="font-mono text-[22px] font-semibold tracking-[0.2em] text-[var(--sf-ink)]">
                    {bookingState.code}
                  </div>
                </div>
                <p className="text-[10px] leading-relaxed text-[var(--sf-muted)]">
                  {bookingState.legs} leg{bookingState.legs === 1 ? "" : "s"} ·{" "}
                  {bookingState.expiresAt
                    ? `expires ${new Date(bookingState.expiresAt).toLocaleString()}`
                    : "no expiry returned"}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(bookingState.code);
                        showToast("Code copied.");
                      } catch {
                        window.prompt("Copy this code:", bookingState.code);
                      }
                    }}
                    className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[var(--sf-line)] bg-[var(--sf-panel)] py-2 text-[11px] font-medium text-[var(--sf-body)]"
                  >
                    <Copy className="w-3 h-3" />
                    Copy code
                  </button>
                  <a
                    href={bookingState.shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => track("code_opened_sportybet", `${bookingState.legs} picks`)}
                    className="flex items-center justify-center gap-1.5 rounded-md border border-[var(--sf-line2)] bg-[var(--sf-raise)] py-2 text-[11px] font-medium text-[var(--sf-ink)]"
                  >
                    <Share2 className="w-3 h-3" />
                    Use code on SportyBet ↗
                  </a>
                </div>

                <button
                  type="button"
                  onClick={() => void handleRecheck()}
                  disabled={rechecking || analysing}
                  className={`w-full py-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 ${
                    rechecking || analysing
                      ? "bg-[var(--sf-panel)] text-slate-500 border-white/10 cursor-not-allowed"
                      : "bg-[var(--sf-raise)] text-slate-100 border-blue-400/30 hover:border-cyan-400/50 cursor-pointer"
                  }`}
                >
                  {rechecking || analysing ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3 h-3" />
                  )}
                  {rechecking || analysing ? "Rechecking…" : "Recheck prices, re-analyse, new code"}
                </button>

                {recheck && (
                  <div className="p-2.5 rounded-xl bg-[var(--sf-shell)] border border-cyan-400/25 space-y-1">
                    <p className="text-[9px] font-bold uppercase tracking-wide text-cyan-300">
                      Rechecked {new Date(recheck.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                      <span className="text-slate-400">Odds</span>
                      <span className="text-right font-bold text-white">
                        {formatOdds(recheck.before.odds)} → {formatOdds(recheck.after.odds)}
                      </span>
                      <span className="text-slate-400">Hit chance</span>
                      <span className="text-right font-bold text-white">
                        {recheck.before.chance}% → {recheck.after.chance}%
                      </span>
                    </div>
                    <p className="text-[9.5px] leading-relaxed text-slate-500">
                      {recheck.before.legs === recheck.after.legs
                        ? "Same picks, fresh prices. If a price moved the code you hold is out of date — the one above is current."
                        : `Picks changed ${recheck.before.legs} → ${recheck.after.legs}: a match left the board.`}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Result: honest failure */}
            {bookingState.status === "error" && (
              <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-400/40 space-y-1">
                <div className="flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  <span className="text-[11px] font-bold text-rose-200">
                    {bookingState.message}
                  </span>
                </div>
                {bookingState.hint && (
                  <p className="text-[10px] text-rose-200/80 leading-relaxed pl-5">
                    {bookingState.hint}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setBookingState({ status: "idle" })}
                  className="ml-5 text-[10px] font-bold text-cyan-300 cursor-pointer"
                >
                  Try again
                </button>
              </div>
            )}

            <p className="text-[9px] leading-relaxed text-slate-500">
              Codes are created by SportyBet&apos;s own booking service from the
              selections above. Sportykit cannot place, confirm or stake a bet — you
              finish in the SportyBet app. 18+ · Bet responsibly.
            </p>
          </div>

          {/* Check an existing code */}
          <div className="scraypr-glass-card rounded-3xl p-5 space-y-2.5">
            <h3 className="text-xs font-extrabold text-white">
              Check a booking code
            </h3>
            <div className="flex items-center gap-2">
              <input
                placeholder="e.g. MSD9Z2"
                id="code-lookup"
                className="flex-1 px-3 py-2 rounded-xl scraypr-input text-xs text-white uppercase tracking-wider focus:outline-none"
              />
              <button
                type="button"
                onClick={async () => {
                  const el = document.getElementById(
                    "code-lookup"
                  ) as HTMLInputElement | null;
                  const code = el?.value?.trim().toUpperCase();
                  if (!code) return;
                  setBookingState({ status: "working" });
                  try {
                    const res = await fetch("/api/booking-slips", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "check_booking_code", code }),
                    });
                    const data = await res.json();
                    if (data.status === "ok" && data.booking) {
                      setBookingState({
                        status: "done",
                        code: data.booking.code,
                        shareUrl: data.booking.shareUrl,
                        expiresAt: data.booking.expiresAt,
                        legs: data.booking.legs?.length ?? 0,
                      });
                    } else {
                      setBookingState({
                        status: "error",
                        message: data.message || "Code not found.",
                      });
                    }
                  } catch {
                    setBookingState({
                      status: "error",
                      message: "Network error while checking the code.",
                    });
                  }
                }}
                className="px-3 py-2 rounded-xl bg-[var(--sf-raise)] border border-blue-400/30 text-[11px] font-bold text-slate-100 cursor-pointer"
              >
                Check
              </button>
            </div>
            <p className="text-[9px] text-slate-500 leading-relaxed">
              Reads a code straight from SportyBet — nothing is stored.
            </p>
          </div>
        </div>
      )}

    </div>
  );
}

/* ------------------------------ Sub-components ------------------------------ */

function MarketChip({
  label,
  odds,
  available,
  selected,
  derived,
  onClick,
}: {
  label: string;
  odds: number;
  available: boolean;
  selected: boolean;
  derived?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!available}
      className={`px-2 py-2 rounded-xl text-center transition-all border ${
        selected
          ? "bg-gradient-to-b from-cyan-500/40 to-blue-600/30 border-cyan-400/70 shadow-[0_0_12px_rgba(34,211,238,0.3)]"
          : available
          ? "bg-[var(--sf-panel)] border-white/10 hover:border-cyan-400/40"
          : "bg-[var(--sf-panel)] border-white/5 opacity-50"
      } ${available ? "cursor-pointer" : "cursor-not-allowed"}`}
      title={derived ? "Price estimated from the model — no stored price for this market" : undefined}
    >
      <div
        className={`text-[10px] font-bold truncate ${
          selected ? "text-white" : "text-slate-300"
        }`}
      >
        {label}
        {derived && <span className="text-cyan-300/70"> *</span>}
      </div>
      <div
        className={`text-xs font-extrabold ${
          selected ? "text-cyan-100" : "text-white"
        }`}
      >
        {formatOdds(odds)}
      </div>
    </button>
  );
}

function SlipSummaryCard({
  analysis,
  stake,
  onStakeChange,
  onRemove,
  onClear,
  onAnalyse,
  onRecheck,
  onSave,
  onShare,
  analysing,
  saving,
  showAnalysis,
  onToggleAnalysis,
  hasConflicts,
  conflicts,
  liveLegCount,
  onOpenCodeTab,
  onOpenPick,
}: {
  analysis: SlipAnalysis;
  stake: number;
  onStakeChange: (v: number) => void;
  onRemove: (matchId: string) => void;
  onClear: () => void;
  onAnalyse: () => void;
  onRecheck: () => void;
  onSave: () => void;
  onShare: () => void;
  analysing: boolean;
  saving: boolean;
  showAnalysis: boolean;
  onToggleAnalysis: () => void;
  hasConflicts: boolean;
  conflicts: string[];
  liveLegCount: number;
  onOpenCodeTab: () => void;
  /** Open the match behind a pick — the whole page, not a tooltip. */
  onOpenPick: (matchId: string) => void;
}) {
  const risk = riskBandClasses(analysis.riskBand);
  const empty = analysis.selectionCount === 0;

  return (
    <div className="scraypr-glass-card rounded-3xl p-4 space-y-3 border border-cyan-400/30">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--sf-quiet)]">
          <Ticket className="h-3.5 w-3.5" />
          Current slip
        </h2>
        {!empty && (
          <button
            type="button"
            onClick={onClear}
            className="text-[10px] font-bold text-rose-300 hover:text-rose-200 flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            Clear slip
          </button>
        )}
      </div>

      {hasConflicts && (
        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-400/40 space-y-1">
          {conflicts.map((c) => (
            <p key={c} className="text-[10px] text-rose-200 leading-relaxed">
              {c}
            </p>
          ))}
        </div>
      )}

      {empty ? (
        <p className="text-[11px] text-slate-400 leading-relaxed">
          No picks yet. Tap a market above to add your first pick — or let Sportykit pick for you.
        </p>
      ) : (
        <div className="space-y-2">
          {analysis.selections.map((sel, index) => (
            <div
              key={sel.matchId}
              className="p-2.5 rounded-2xl bg-[var(--sf-panel)] border border-white/10 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onOpenPick(sel.matchId)}
                  className="min-w-0 flex-1 text-left cursor-pointer group"
                  aria-label={`Open ${sel.matchTitle} — analysis, reports and prediction`}
                >
                  <div className="text-[9px] font-bold uppercase tracking-wider text-cyan-300">
                    {index + 1}. {sel.leagueName} • {sel.kickoff}
                  </div>
                  <div className="text-[11px] font-extrabold text-white truncate flex items-center gap-1">
                    <span className="truncate">{sel.homeTeam} vs {sel.awayTeam}</span>
                    <ChevronRight className="w-3 h-3 shrink-0 text-cyan-400/70 group-hover:text-cyan-300" />
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-extrabold text-white">
                    {formatOdds(sel.odds)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemove(sel.matchId)}
                    className="w-6 h-6 rounded-lg bg-rose-500/15 border border-rose-400/30 flex items-center justify-center text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                    aria-label={`Remove ${sel.matchTitle}`}
                  >
                    <Scissors className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-400/30 text-[9px] font-bold text-cyan-200">
                  {sel.marketLabel}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[9px] text-slate-400">
                    {sel.confidencePercent}% model
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[8px] font-bold border ${riskBandClasses(sel.riskBand).bg} ${riskBandClasses(sel.riskBand).text} ${riskBandClasses(sel.riskBand).border}`}
                  >
                    {sel.riskBand}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Totals */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-[var(--sf-line)] bg-[var(--sf-field)] px-3 py-2.5">
          <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--sf-quiet)]">
            Selections
          </div>
          <div className="mt-1 text-[17px] font-semibold leading-none text-[var(--sf-ink)] tabular-nums">
            {analysis.selectionCount}
          </div>
        </div>
        <div className="rounded-lg border border-[var(--sf-line)] bg-[var(--sf-field)] px-3 py-2.5">
          <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--sf-quiet)]">
            Combined odds
          </div>
          <div className="mt-1 text-[17px] font-semibold leading-none text-[var(--sf-accent)] tabular-nums">
            {formatOdds(analysis.totalOdds)}
          </div>
        </div>
      </div>

      {/* Stake + returns */}
      <div className="space-y-2 rounded-lg border border-[var(--sf-line)] bg-[var(--sf-field)] px-3 py-2.5">
        <label className="flex items-center justify-between gap-2">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--sf-quiet)]">
            Stake
          </span>
          <span className="flex items-center gap-1.5 rounded-md border border-[var(--sf-line)] bg-[var(--sf-panel)] px-2 py-1">
            <input
              type="number"
              min={1}
              step={10}
              value={Number.isFinite(stake) ? stake : 0}
              onChange={(e) => onStakeChange(Number(e.target.value))}
              className="w-20 bg-transparent text-right text-xs font-semibold text-[var(--sf-ink)] tabular-nums focus:outline-none"
              aria-label="Stake amount"
            />
            <span className="font-mono text-[9px] text-[var(--sf-quiet)]">PTS</span>
          </span>
        </label>
        <div className="flex items-center justify-between border-t border-[var(--sf-line)] pt-2">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--sf-quiet)]">
            Potential return
          </span>
          <span className="text-[15px] font-semibold text-[var(--sf-ink)] tabular-nums">
            {formatAmount(analysis.potentialReturn)}
          </span>
        </div>
        {analysis.potentialProfit > 0 && (
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--sf-quiet)]">Profit</span>
            <span className="text-xs font-semibold text-[var(--sf-ok)] tabular-nums">
              +{formatAmount(analysis.potentialProfit)}
            </span>
          </div>
        )}
      </div>

      {/* Risk strip */}
      {!empty && (
        <div
          className={`flex items-center justify-between p-2.5 rounded-2xl border ${risk.bg} ${risk.border}`}
        >
          <div>
            <div className="text-[9px] uppercase tracking-wide text-slate-300">
              Combined risk
            </div>
            <div className={`text-xs font-extrabold ${risk.text}`}>
              {analysis.riskBand}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[9px] uppercase tracking-wide text-slate-300">
              Est. hit chance
            </div>
            <div className="text-xs font-extrabold text-white">
              {analysis.combinedProbability}%
            </div>
          </div>
        </div>
      )}

      {showAnalysis && !empty && (
        <SlipAnalysisPanel
          analysis={analysis}
          onClose={onToggleAnalysis}
          onDropLeg={onRemove}
          onGetCode={onOpenCodeTab}
        />
      )}

      {/* Actions */}
      <div className="space-y-2 pt-1">
        <button
          type="button"
          onClick={showAnalysis ? onRecheck : onAnalyse}
          disabled={empty || analysing}
          className={`w-full py-3 rounded-2xl font-bold text-sm text-white transition-all flex items-center justify-center gap-2 ${
            empty || analysing
              ? "bg-[var(--sf-raise)] text-slate-500 cursor-not-allowed"
              : "scraypr-btn-gradient cursor-pointer active:scale-[0.99]"
          }`}
        >
          {analysing ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : showAnalysis ? (
            <RotateCcw className="w-4 h-4" />
          ) : (
            <SlidersHorizontal className="w-4 h-4" />
          )}
          {analysing
            ? "Rechecking the board…"
            : showAnalysis
            ? "Recheck — re-price & re-analyse"
            : "Analyze & predict my slip"}
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onSave}
            disabled={empty || saving}
            className={`py-2.5 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all ${
              empty || saving
                ? "bg-[var(--sf-panel)] text-slate-500 border-white/10 cursor-not-allowed"
                : "bg-[var(--sf-raise)] text-slate-100 border-blue-400/30 hover:border-cyan-400/50 cursor-pointer"
            }`}
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5" />
            )}
            Save Slip
          </button>
          <button
            type="button"
            onClick={onShare}
            disabled={empty}
            className={`py-2.5 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all ${
              empty
                ? "bg-[var(--sf-panel)] text-slate-500 border-white/10 cursor-not-allowed"
                : "bg-[var(--sf-raise)] text-slate-100 border-blue-400/30 hover:border-cyan-400/50 cursor-pointer"
            }`}
          >
            <Share2 className="w-3.5 h-3.5" />
            Share Slip
          </button>
        </div>

        <div
          className={`p-2.5 rounded-2xl border flex items-start gap-2 ${
            liveLegCount > 0
              ? "bg-emerald-500/10 border-emerald-400/30"
              : "bg-cyan-500/10 border-cyan-400/25"
          }`}
        >
          {liveLegCount > 0 ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <Ticket className="w-3.5 h-3.5 text-cyan-300 shrink-0 mt-0.5" />
          )}
          <p
            className={`text-[10px] leading-relaxed ${
              liveLegCount > 0 ? "text-emerald-200/90" : "text-cyan-200/85"
            }`}
          >
            {liveLegCount > 0 ? (
              <>
                {liveLegCount} live leg{liveLegCount === 1 ? "" : "s"} ready — the{" "}
                <strong>Code</strong> tab will issue a genuine SportyBet booking
                code.{" "}
                <button
                  type="button"
                  onClick={onOpenCodeTab}
                  className="font-bold underline underline-offset-2 cursor-pointer"
                >
                  Get the code →
                </button>
              </>
            ) : (
              <>
                SportyBet booking codes are live. Add a match from the{" "}
                <strong>Live</strong> tab, or let{" "}
                <strong>AI Picks</strong> build one for you in a single tap.
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

type LegVerdict = "Strong" | "Fair" | "Risky" | "Drop";

/**
 * The plain-English verdict for one leg, straight from the model numbers:
 * confidence is the de-vigged probability, so a leg the bookmaker prices long
 * and the model reads short is the one to keep.
 */
function legVerdict(sel: SlipSelectionAnalysis): {
  verdict: LegVerdict;
  tone: string;
  reason: string;
} {
  const pct = sel.confidencePercent;
  const verdict: LegVerdict =
    pct >= 60 ? "Strong" : pct >= 45 ? "Fair" : pct >= 28 ? "Risky" : "Drop";

  const tone =
    verdict === "Strong"
      ? "bg-emerald-500/15 text-emerald-200 border-emerald-400/35"
      : verdict === "Fair"
      ? "bg-cyan-500/15 text-cyan-200 border-cyan-400/35"
      : verdict === "Risky"
      ? "bg-amber-500/15 text-amber-200 border-amber-400/35"
      : "bg-rose-500/15 text-rose-200 border-rose-400/35";

  // Say which side of fair the price sits on, without pretending a banker is value.
  const edgeLine = sel.hasValue
    ? `the price is ${sel.edgePercent}% better than fair`
    : `the price sits ${Math.abs(sel.edgePercent)}% under fair — you are paying a little for the safety`;

  const reason =
    verdict === "Strong"
      ? `The model reads this at ${pct}% and ${edgeLine}. This is the pick that holds the slip together.`
      : verdict === "Fair"
      ? `Fairly priced for ${pct}% — ${edgeLine}. Fine to keep, not the anchor.`
      : verdict === "Risky"
      ? `Only ${pct}% — ${edgeLine}. It can land, but this is the kind of pick that cuts a slip.`
      : `Just ${pct}% — ${edgeLine}. I would not carry this one.`;

  return { verdict, tone, reason };
}

/** The one recommendation that matters, in a sentence. */
function slipAdvice(analysis: SlipAnalysis): string {
  const verdicts = analysis.selections.map((sel) => legVerdict(sel).verdict);
  const strong = verdicts.filter((v) => v === "Strong").length;
  const risky = verdicts.filter((v) => v === "Risky").length;
  const drops = verdicts.filter((v) => v === "Drop").length;
  const legs = analysis.selectionCount;

  if (drops > 0) {
    return `${drops} pick${drops === 1 ? "" : "s"} here sits below 28% — drop ${
      drops === 1 ? "it" : "them"
    } and the slip gets steadier.${
      strong > 0 ? ` ${strong} strong pick${strong === 1 ? "" : "s"} can carry the rest.` : ""
    }`;
  }
  if (risky > 0) {
    return `${risky} pick${risky === 1 ? "" : "s"} sit${risky === 1 ? "s" : ""} in the 28–45% range. Keeping ${
      strong > 0 ? `only the ${strong} strong pick${strong === 1 ? "" : "s"}` : "just the fair ones"
    } lifts the hit chance a lot for a smaller return.`;
  }
  if (legs === 1) {
    return `One pick at ${analysis.combinedProbability}% and ${formatOdds(
      analysis.totalOdds
    )}. Single bets are the honest way to take a short price.`;
  }
  if (legs === 2 && analysis.combinedProbability >= 30) {
    return `Two picks at ${analysis.combinedProbability}% combined for ${formatOdds(
      analysis.totalOdds
    )}. That is a fair multiple — no leg here is the weak link.`;
  }
  if (analysis.combinedProbability < 40) {
    return `Every pick holds up on its own, but ${legs} together is only a ${analysis.combinedProbability}% shot.`;
  }
  return `${legs} steady picks at ${analysis.combinedProbability}% combined for ${formatOdds(
    analysis.totalOdds
  )}. About as safe as a multiple gets.`;
}

function SlipAnalysisPanel({
  analysis,
  onClose,
  onDropLeg,
  onGetCode,
}: {
  analysis: SlipAnalysis;
  onClose: () => void;
  onDropLeg: (matchId: string) => void;
  onGetCode: () => void;
}) {
  const risk = riskBandClasses(analysis.riskBand);
  const counts = analysis.selections.reduce<Record<LegVerdict, number>>(
    (acc, sel) => {
      acc[legVerdict(sel).verdict] += 1;
      return acc;
    },
    { Strong: 0, Fair: 0, Risky: 0, Drop: 0 }
  );

  return (
    <div className="p-3 rounded-2xl bg-[var(--sf-panel)] border border-cyan-400/25 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-extrabold text-white flex items-center gap-1.5">
          <TrendingUp className="w-3.5 h-3.5 text-cyan-400" />
          Prediction — pick by pick
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="text-[10px] font-semibold text-slate-400 hover:text-white cursor-pointer"
        >
          Hide
        </button>
      </div>

      {/* Verdict tally */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {(["Strong", "Fair", "Risky", "Drop"] as LegVerdict[])
          .filter((v) => counts[v] > 0)
          .map((v) => (
            <span
              key={v}
              className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${legVerdict(
                analysis.selections.find((sel) => legVerdict(sel).verdict === v)!
              ).tone}`}
            >
              {counts[v]} {v.toLowerCase()}
            </span>
          ))}
        <span className={`ml-auto text-[10px] font-extrabold ${risk.text}`}>
          {analysis.combinedProbability}% combined
        </span>
      </div>

      <p className="text-[11px] leading-relaxed text-slate-200">{analysis.summary}</p>

      {/* What I would do */}
      <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-400/25 flex items-start gap-2">
        <Lightbulb className="w-3.5 h-3.5 text-cyan-300 shrink-0 mt-0.5" />
        <p className="text-[10.5px] leading-relaxed text-cyan-100/90">
          <strong className="text-cyan-200">What I&apos;d do: </strong>
          {slipAdvice(analysis)}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Metric label="Est. hit chance" value={`${analysis.combinedProbability}%`} />
        <Metric label="Combined odds" value={formatOdds(analysis.totalOdds)} />
        <Metric
          label="Avg model edge"
          value={`${analysis.averageEdge > 0 ? "+" : ""}${analysis.averageEdge}%`}
          accent={analysis.averageEdge > 0 ? "text-emerald-300" : "text-rose-300"}
        />
        <Metric label="Risk" value={analysis.riskBand} accent={risk.text} />
      </div>

      {analysis.warnings.length > 0 && (
        <div className="space-y-1.5">
          {analysis.warnings.map((w) => (
            <div
              key={w}
              className="flex items-start gap-1.5 p-2 rounded-xl bg-amber-500/10 border border-amber-400/25"
            >
              <TriangleAlert className="w-3 h-3 text-amber-300 shrink-0 mt-0.5" />
              <span className="text-[10px] leading-relaxed text-amber-100/90">{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* One card per pick — tap the reason open, drop what does not hold up. */}
      <div className="space-y-2">
        {analysis.selections.map((sel, i) => {
          const { verdict, tone, reason } = legVerdict(sel);
          return (
            <div key={sel.matchId} className="p-2.5 rounded-xl bg-[var(--sf-panel)] border border-white/10 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-white truncate">
                  {i + 1}. {sel.homeTeam} vs {sel.awayTeam}
                </span>
                <span className={`px-1.5 py-0.5 rounded-md text-[8px] font-bold border shrink-0 ${tone}`}>
                  {verdict} · {sel.confidencePercent}%
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[9px] text-slate-400">
                <span className="font-semibold text-slate-300">{sel.marketLabel}</span>
                <span className="text-slate-600">•</span>
                <span>{formatOdds(sel.odds)}</span>
                <span className="text-slate-600">•</span>
                <span>
                  {sel.leagueName}
                  {sel.kickoff && !Number.isNaN(new Date(sel.kickoff).getTime())
                    ? ` · ${new Date(sel.kickoff).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`
                    : ""}
                </span>
              </div>
              <p className="text-[10px] leading-relaxed text-slate-300">{reason}</p>
              {sel.insights.length > 0 && (
                <ul className="space-y-0.5">
                  {sel.insights.slice(0, 2).map((insight) => (
                    <li
                      key={insight}
                      className="text-[9.5px] leading-relaxed text-slate-500 flex items-start gap-1"
                    >
                      <span className="text-cyan-500">•</span>
                      {insight}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center justify-between pt-0.5">
                <span className="text-[9px] text-slate-500">
                  Fair {formatOdds(sel.fairOdds)} • offered {formatOdds(sel.odds)}
                </span>
                <button
                  type="button"
                  onClick={() => onDropLeg(sel.matchId)}
                  className="text-[9px] font-bold text-rose-300 hover:text-rose-200 cursor-pointer"
                >
                  Drop this leg
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onGetCode}
        className="w-full py-2.5 rounded-2xl scraypr-btn-gradient text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Ticket className="w-3.5 h-3.5" />
        Get the booking code
      </button>

      <p className="text-[9px] leading-relaxed text-slate-500">
        Prices are the bookmaker&apos;s live prices and can move before you book.
        Percentages are those prices with the margin removed; the combined chance
        multiplies the legs and assumes they are independent. An estimate, not a
        guarantee. 18+ · Bet responsibly.
      </p>
    </div>
  );
}

function Metric({
  label,
  value,
  accent = "text-white",
}: {
  label: string;
  value: string;
  accent?: string;
}) {
  return (
    <div className="p-2 rounded-xl bg-[var(--sf-panel)] border border-white/10">
      <div className="text-[9px] uppercase tracking-wide text-slate-400">
        {label}
      </div>
      <div className={`text-sm font-extrabold ${accent}`}>{value}</div>
    </div>
  );
}

function SavedSlipCard({
  slip,
  busy,
  onReopen,
  onDuplicate,
  onDelete,
  onRename,
  onShare,
}: {
  slip: SavedSlip;
  busy: boolean;
  onReopen: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onRename: (title: string) => void;
  onShare: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(slip.title);
  const risk = riskBandClasses(slip.riskBand as SlipAnalysis["riskBand"]);

  return (
    <div className="scraypr-glass-card rounded-2xl p-4 space-y-2.5 border border-cyan-400/20">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <div className="flex items-center gap-1.5">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="flex-1 px-2 py-1 rounded-lg scraypr-input text-xs text-white focus:outline-none"
                autoFocus
              />
              <button
                type="button"
                onClick={() => {
                  onRename(title);
                  setRenaming(false);
                }}
                className="text-[10px] font-bold text-cyan-300 cursor-pointer"
              >
                Save
              </button>
            </div>
          ) : (
            <h3 className="text-sm font-extrabold text-white truncate">
              {slip.title}
            </h3>
          )}
          <p className="mt-0.5 text-[10px] text-slate-400">
            {slip.reference} •{" "}
            {new Date(slip.createdAt).toLocaleDateString("en-US", {
              day: "numeric",
              month: "short",
            })}{" "}
            • {slip.selectionCount} leg{slip.selectionCount === 1 ? "" : "s"}
          </p>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[9px] font-bold border shrink-0 ${risk.bg} ${risk.text} ${risk.border}`}
        >
          {slip.riskBand}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {slip.selections.slice(0, 4).map((sel) => (
          <span
            key={sel.matchId}
            className="px-1.5 py-0.5 rounded-md bg-[var(--sf-panel)] border border-white/10 text-[9px] font-semibold text-slate-300"
          >
            {sel.homeTeam} · {MARKET_BY_ID[sel.market]?.short ?? sel.market}
          </span>
        ))}
        {slip.selections.length > 4 && (
          <span className="px-1.5 py-0.5 rounded-md bg-[var(--sf-panel)] border border-white/10 text-[9px] text-slate-400">
            +{slip.selections.length - 4} more
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <div className="p-2 rounded-xl bg-[var(--sf-panel)] border border-white/10 text-center">
          <div className="text-[8px] uppercase tracking-wide text-slate-500">
            Odds
          </div>
          <div className="text-xs font-extrabold text-cyan-200">
            {formatOdds(slip.totalOdds)}
          </div>
        </div>
        <div className="p-2 rounded-xl bg-[var(--sf-panel)] border border-white/10 text-center">
          <div className="text-[8px] uppercase tracking-wide text-slate-500">
            Stake
          </div>
          <div className="text-xs font-extrabold text-white">
            {formatAmount(slip.stake)}
          </div>
        </div>
        <div className="p-2 rounded-xl bg-[var(--sf-panel)] border border-white/10 text-center">
          <div className="text-[8px] uppercase tracking-wide text-slate-500">
            Returns
          </div>
          <div className="text-xs font-extrabold text-emerald-300">
            {formatAmount(slip.potentialReturn)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        <ActionButton icon={Plus} label="Reopen" onClick={onReopen} disabled={busy} />
        <ActionButton icon={Copy} label="Copy" onClick={onDuplicate} disabled={busy} />
        <ActionButton icon={Share2} label="Share" onClick={onShare} disabled={busy} />
        <ActionButton
          icon={renaming ? CheckCircle2 : FileText}
          label={renaming ? "Done" : "Rename"}
          onClick={() => setRenaming((v) => !v)}
          disabled={busy}
        />
      </div>

      <button
        type="button"
        onClick={onDelete}
        disabled={busy}
        className="w-full py-1.5 rounded-xl bg-rose-500/10 border border-rose-400/30 text-[10px] font-bold text-rose-300 hover:bg-rose-500/20 flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
      >
        <Trash2 className="w-3 h-3" />
        Delete slip
      </button>
    </div>
  );
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  disabled,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="py-2 rounded-xl bg-[var(--sf-raise)] border border-blue-400/25 text-[9px] font-bold text-slate-200 hover:border-cyan-400/50 flex flex-col items-center gap-1 cursor-pointer disabled:opacity-50"
    >
      <Icon className="w-3.5 h-3.5" />
      {label}
    </button>
  );
}
