import type { Fixture, FixtureDetail } from "@/lib/football/types";

/**
 * The research pass behind "Predict for me".
 *
 * This is the part that takes time, and it is meant to. For every shortlisted
 * fixture Sportykit reads the things a person would read before deciding:
 *
 *   • the price and what the market itself implies (de-vigged),
 *   • both teams' last six results, goals scored and conceded,
 *   • where each club sits in its table, and the gap between them,
 *   • the head-to-head record,
 *   • the line-up: formation, who starts, who is only on the bench — which is
 *     how availability and rotation show up in a free feed,
 *   • the feed's own written observations, which carry the injury and squad
 *     notes the structured fields do not.
 *
 * Then it scores the candidates and keeps only the ones that clear the floor.
 * Nothing here promises a win: a 60-70% read is a strong read, not a certainty,
 * and the copy the user sees says exactly that.
 */

export interface ResearchSignals {
  /** Model probability the chosen market lands, 0..1. */
  probability: number;
  /** Which way the numbers point, -1..1 (negative = away). */
  lean: number;
  formHome: { points: number; played: number; goalsFor: number; goalsAgainst: number };
  formAway: { points: number; played: number; goalsFor: number; goalsAgainst: number };
  tableGap: number | null;
  h2h: { home: number; draw: number; away: number; meetings: number } | null;
  lineups: {
    homeFormation: string | null;
    awayFormation: string | null;
    homeStarters: number;
    awayStarters: number;
    homeBench: number;
    awayBench: number;
  } | null;
  /** The feed's own words about injuries, suspensions and rotation. */
  notes: string[];
  /** Price the market is offering versus the model's fair price. */
  odds: number | null;
  fairOdds: number | null;
  /** 0..100 — how much of the evidence agrees. Never sold as a guarantee. */
  score: number;
  /** False when there was no bookmaker price and the model priced the pick. */
  marketPriced: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function parseScore(score: string): [number, number] {
  const m = /(\d+)\s*[-–:]\s*(\d+)/.exec(score);
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
}

/** Points, goals for and against from the last six results. */
export function formPoints(games: FixtureDetail["form"]["home"]) {
  let points = 0;
  let goalsFor = 0;
  let goalsAgainst = 0;
  for (const g of games.slice(0, 6)) {
    const [a, b] = parseScore(g.score);
    const mine = g.atHome ? a : b;
    const theirs = g.atHome ? b : a;
    goalsFor += mine;
    goalsAgainst += theirs;
    points += g.result === "W" ? 3 : g.result === "D" ? 1 : 0;
  }
  return { points, played: Math.min(games.length, 6), goalsFor, goalsAgainst };
}

/**
 * Which single market has the best evidence on this fixture.
 *
 * `allowUnpriced` is the difference between "we cannot pick" and "we can pick
 * without a bookmaker". SportyBet rate-limits us, and when it does the board
 * arrives with no prices at all — the old code then found nothing to shortlist
 * and told the player the board was quiet, which was untrue. With this flag the
 * model prices the pick itself at fair odds (1 / probability) and the pick says
 * so, because our own read is the product; the bookmaker's price is a
 * cross-check, not the source.
 */
export function bestMarketFor(
  fixture: Fixture,
  opts: { allowUnpriced?: boolean } = {}
): {
  market: "HOME_WIN" | "DRAW" | "AWAY_WIN" | "OVER_2_5" | "UNDER_2_5" | "BTTS_YES" | "BTTS_NO";
  probability: number;
  odds: number | null;
  label: string;
  priced: boolean;
} | null {
  const fc = fixture.forecast;
  const prices = fixture.prices;
  if (!fc) return null;

  const options: { market: "HOME_WIN" | "DRAW" | "AWAY_WIN" | "OVER_2_5" | "UNDER_2_5" | "BTTS_YES" | "BTTS_NO"; probability: number; odds: number | null; label: string }[] = [
    { market: "HOME_WIN", probability: fc.home, odds: prices?.home ?? null, label: "Home win" },
    { market: "AWAY_WIN", probability: fc.away, odds: prices?.away ?? null, label: "Away win" },
    { market: "OVER_2_5", probability: fc.over25 ?? 0, odds: prices?.over25 ?? null, label: "Over 2.5 goals" },
    { market: "UNDER_2_5", probability: fc.over25 != null ? 100 - fc.over25 : 0, odds: prices?.under25 ?? null, label: "Under 2.5 goals" },
    { market: "BTTS_YES", probability: fc.bttsYes ?? 0, odds: prices?.bttsYes ?? null, label: "Both teams to score" },
    { market: "BTTS_NO", probability: fc.bttsYes != null ? 100 - fc.bttsYes : 0, odds: prices?.bttsNo ?? null, label: "Both teams to score — no" },
  ];

  /**
   * The model only ever rates a side or a goals market; a draw is where models
   * are weakest, so it is priced in but never the automatic choice.
   */
  const priced = options.filter((o) => o.probability > 0 && o.odds && o.odds >= 1.15);
  if (priced.length > 0) {
    priced.sort((a, b) => b.probability - a.probability);
    const top = priced[0];
    // Below 52% on a two-way or three-way market, nothing here is worth a pick.
    if (top.probability < 52) return null;
    return {
      market: top.market,
      probability: top.probability / 100,
      odds: top.odds,
      label: top.label,
      priced: true,
    };
  }

  if (!opts.allowUnpriced) return null;

  // No bookmaker price: our model prices it, and says so.
  const modelOnly = options
    .filter((o) => o.probability > 0)
    .map((o) => ({ ...o, odds: Number((100 / o.probability).toFixed(2)) }));
  if (modelOnly.length === 0) return null;
  modelOnly.sort((a, b) => b.probability - a.probability);
  const top = modelOnly[0];
  if (top.probability < 52) return null;
  return {
    market: top.market,
    probability: top.probability / 100,
    odds: top.odds,
    label: top.label,
    priced: false,
  };
}

/** Blend every signal into one score, and say which signals said what. */
export function scoreFixture(
  fixture: Fixture,
  choice: { market: string; probability: number; odds: number | null; priced?: boolean },
  detail: FixtureDetail | null
): ResearchSignals {
  const home = detail ? formPoints(detail.form.home) : { points: 0, played: 0, goalsFor: 0, goalsAgainst: 0 };
  const away = detail ? formPoints(detail.form.away) : { points: 0, played: 0, goalsFor: 0, goalsAgainst: 0 };

  const tableGap =
    detail?.table.home && detail?.table.away
      ? (detail.table.home.position ?? 0) - (detail.table.away.position ?? 0)
      : null;

  const h2h = detail
    ? {
        home: detail.h2h.homeWins,
        draw: detail.h2h.draws,
        away: detail.h2h.awayWins,
        meetings: detail.h2h.meetings.length,
      }
    : null;

  const lineups = detail
    ? {
        homeFormation: detail.lineups.home?.formation ?? null,
        awayFormation: detail.lineups.away?.formation ?? null,
        homeStarters: detail.lineups.home?.starters.length ?? 0,
        awayStarters: detail.lineups.away?.starters.length ?? 0,
        homeBench: detail.lineups.home?.subs.length ?? 0,
        awayBench: detail.lineups.away?.subs.length ?? 0,
      }
    : null;

  // Form difference, normalised to -1..1 (18 points is a perfect six).
  const formEdge = home.played && away.played ? clamp((home.points - away.points) / 12, -1, 1) : 0;
  // Table edge: positive means the home side is higher up.
  const tableEdge = tableGap === null ? 0 : clamp(tableGap / 12, -1, 1);
  // Head-to-head edge.
  const h2hEdge = h2h && h2h.meetings > 0 ? clamp((h2h.home - h2h.away) / h2h.meetings, -1, 1) : 0;
  // A full bench and eleven starters is a squad without a crisis.
  const squadEdge =
    lineups && lineups.homeStarters && lineups.awayStarters
      ? clamp((lineups.homeStarters - lineups.awayStarters) / 11, -0.5, 0.5) +
        clamp((lineups.homeBench - lineups.awayBench) / 14, -0.3, 0.3)
      : 0;

  const isHomeSide = choice.market === "HOME_WIN";
  const isAwaySide = choice.market === "AWAY_WIN";
  const direction = isHomeSide ? 1 : isAwaySide ? -1 : 0;

  const lean = direction === 0 ? 0 : direction * (0.45 * formEdge + 0.3 * tableEdge + 0.15 * h2hEdge + 0.1 * squadEdge);

  // Goals markets lean on the same form numbers, through goals per game.
  const goalsEdge =
    direction === 0 && home.played && away.played
      ? clamp(((home.goalsFor + home.goalsAgainst + away.goalsFor + away.goalsAgainst) / (2 * home.played) - 2.6) / 2, -1, 1)
      : 0;

  const fair = 1 / choice.probability;
  const valueEdge = choice.odds ? clamp((choice.odds - fair) / fair, -0.5, 0.5) : 0;

  // The blend. Market probability leads; form and value move it.
  const base = choice.probability * 100;
  const adj =
    (direction === 0 ? goalsEdge : lean) * 9 +
    valueEdge * 8 +
    (lineups && lineups.homeStarters >= 11 && lineups.awayStarters >= 11 ? 2 : 0);

  const score = clamp(base + adj, 0, 96);

  return {
    probability: choice.probability,
    lean: direction === 0 ? goalsEdge : lean,
    formHome: home,
    formAway: away,
    tableGap,
    h2h,
    lineups,
    notes: detail?.insights?.slice(0, 4) ?? [],
    odds: choice.odds,
    fairOdds: Number(fair.toFixed(2)),
    score: Math.round(score),
    marketPriced: choice.priced !== false,
  };
}

/** The one-line "why" shown under a pick — built from the signals above, never invented. */
export function whyLine(fixture: Fixture, signals: ResearchSignals): string {
  const bits: string[] = [];
  const homeFormLabel = signals.formHome.played
    ? `${fixture.home.short} ${signals.formHome.points}pts in ${signals.formHome.played}`
    : null;
  const awayFormLabel = signals.formAway.played
    ? `${fixture.away.short} ${signals.formAway.points}pts in ${signals.formAway.played}`
    : null;
  if (homeFormLabel && awayFormLabel) bits.push(`${homeFormLabel}, ${awayFormLabel}`);

  if (signals.tableGap !== null && signals.tableGap !== 0) {
    const higher = signals.tableGap < 0 ? fixture.home.short : fixture.away.short;
    bits.push(`${higher} higher in the table`);
  }
  if (signals.h2h && signals.h2h.meetings >= 3) {
    bits.push(`H2H ${signals.h2h.home}-${signals.h2h.draw}-${signals.h2h.away}`);
  }
  if (signals.lineups?.homeFormation || signals.lineups?.awayFormation) {
    bits.push(`${signals.lineups.homeFormation ?? "—"} v ${signals.lineups.awayFormation ?? "—"}`);
  }
  if (signals.odds && signals.fairOdds && Math.abs(signals.odds - signals.fairOdds) > 0.01) {
    const edge = ((signals.odds - signals.fairOdds) / signals.fairOdds) * 100;
    bits.push(
      edge > 2
        ? `priced ${edge.toFixed(0)}% above fair`
        : edge < -8
        ? `priced short of fair`
        : "priced about fair"
    );
  }
  if (bits.length) return bits.join(" · ");
  return signals.marketPriced
    ? "Model and market agree on this one."
    : "Our own read from form, table and team sheets — no bookmaker price on this one.";
}
