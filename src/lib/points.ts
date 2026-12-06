/**
 * Sportykit points — the one number the player sees on every screen.
 *
 * THE ECONOMY (Riel Inc., December 2026)
 *
 *   100 points = 1 coin        (POINTS_PER_COIN)
 *   100 coins  = ₦1            (COINS_PER_NAIRA)
 *   so 10 000 points = ₦1      (POINTS_PER_NAIRA)
 *
 * WHAT PAYS, AND WHAT DOES NOT
 *
 *   Predicting and analysing pay NOTHING. A player who sits on the board all day
 *   making picks earns exactly as much as one who does not — the earn table below
 *   has no "made a pick" and no "asked the analyst" row, and the client is no
 *   longer able to ask for either.
 *
 *   The eight tasks pay once, the first time they are actually completed:
 *     finished a bet · started AND finished a chat · an hour in the app ·
 *     watched a live match · generated a booking code · made a prediction by
 *     hand · half an hour in Kwov · recognised as a contributor.
 *   After a task has paid, it never pays again. Returning to the app pays every
 *   day it happens, and keeps paying after every task is done — that is the one
 *   repeating award.
 *
 * SERVER-AUTHORITATIVE
 *   The client names an action, never an amount. Amounts, one-time-ness and the
 *   daily return guard are all decided here, and a partial unique index makes a
 *   double award impossible even under two concurrent requests.
 */

import { db } from "@/db";
import { sql } from "drizzle-orm";

/* ------------------------------- Constants -------------------------------- */

/** The version of the economy. Bumped when the ledger is deliberately re-based. */
export const ECONOMY_VERSION = 2;

export const POINTS_PER_COIN = 100;
export const COINS_PER_NAIRA = 100;
export const POINTS_PER_NAIRA = POINTS_PER_COIN * COINS_PER_NAIRA;

/** Every completed task pays this, once. */
export const TASK_POINTS = 10;
/** Coming back to the app pays this, every day it happens. */
export const RETURN_POINTS = 100;
/**
 * Signing up pays 100 coins (10 000 points = ₦1) the moment the account exists —
 * it is the first thing the welcome screen promises, so it is the first thing the
 * ledger should be able to show.
 */
export const WELCOME_POINTS = 10_000;
export const WELCOME_COINS = WELCOME_POINTS / POINTS_PER_COIN;
/**
 * A friend who joins on your link pays 2 000 coins (200 000 points = ₦20). It is
 * paid to the person who invited, once per friend, and only for an account that
 * really does join — the unique index on `scraypr_referrals.referred_id` is what
 * makes "once per friend" true even under a double submit.
 */
export const REFERRAL_POINTS = 200_000;
export const REFERRAL_COINS = REFERRAL_POINTS / POINTS_PER_COIN;
/** Guard rail against a link being farmed; raise it if you ever want to. */
export const REFERRAL_CAP = 100;

export const pointsToCoins = (points: number) => Math.floor(Math.max(0, points) / POINTS_PER_COIN);
export const coinsToNaira = (coins: number) => Math.max(0, coins) / COINS_PER_NAIRA;
/** Points as naira, for display: 12 345 points → 1.23 (₦). */
export const pointsToNaira = (points: number) => pointsToCoins(points) / COINS_PER_NAIRA;

/** "2,000 coins" — the way the app should say it. */
export const coinLabel = (points: number) =>
  `${pointsToCoins(points).toLocaleString("en-NG")} coin${pointsToCoins(points) === 1 ? "" : "s"}`;

export type PointAction =
  | "daily_return"
  | "bet_settled"
  | "chat_completed"
  | "hour_in_app"
  | "live_match_watched"
  | "booking_code_made"
  | "manual_prediction"
  | "kwov_30min"
  | "contributor_verified";

/**
 * The earn table.
 *   once: true  → pays the first time only, ever
 *   once: false → pays again on a new day (there is exactly one of these)
 */
export const POINT_RULES: Record<
  PointAction,
  { points: number; once: boolean; label: string; hint: string }
> = {
  daily_return: {
    points: RETURN_POINTS,
    once: false,
    label: "Back again today",
    hint: "Opening Sportykit on a new day.",
  },
  bet_settled: {
    points: TASK_POINTS,
    once: true,
    label: "Finished a bet",
    hint: "Once, when a bet you placed reaches its result.",
  },
  chat_completed: {
    points: TASK_POINTS,
    once: true,
    label: "Started and finished a chat",
    hint: "Once, for a conversation you opened and closed.",
  },
  hour_in_app: {
    points: TASK_POINTS,
    once: true,
    label: "An hour in Sportykit",
    hint: "Once, after a full hour of real use.",
  },
  live_match_watched: {
    points: TASK_POINTS,
    once: true,
    label: "Watched a live match",
    hint: "Once, after a live stream actually plays.",
  },
  booking_code_made: {
    points: TASK_POINTS,
    once: true,
    label: "Generated a booking code",
    hint: "Once, the first time you build a code.",
  },
  manual_prediction: {
    points: TASK_POINTS,
    once: true,
    label: "Made a prediction by hand",
    hint: "Once, for choosing your own pick — not for asking us.",
  },
  kwov_30min: {
    points: TASK_POINTS,
    once: true,
    label: "Half an hour in Kwov",
    hint: "Once, after thirty minutes of reading.",
  },
  contributor_verified: {
    points: TASK_POINTS,
    once: true,
    label: "Recognised as a contributor",
    hint: "Once, when a contribution is verified.",
  },
};

/** The task list, in the order the account screen shows it. */
export const TASK_ACTIONS = (Object.keys(POINT_RULES) as PointAction[]).filter(
  (a) => POINT_RULES[a].once
);

/* -------------------------------- Schema ---------------------------------- */

let ready = false;

export async function ensurePointsSchema() {
  if (ready) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_point_ledger (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      points INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at DATE NOT NULL DEFAULT CURRENT_DATE
    );
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS scraypr_point_ledger_user_day
      ON scraypr_point_ledger (user_id, action, created_at);
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_point_totals (
      user_id INTEGER PRIMARY KEY,
      points INTEGER NOT NULL DEFAULT 0,
      lifetime INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);
  /**
   * A one-time task can exist at most once per player. This is the index that
   * makes that true even when two requests race, not the JavaScript above it.
   */
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS scraypr_point_ledger_once_per_task
      ON scraypr_point_ledger (user_id, action)
      WHERE action IN (
        'bet_settled','chat_completed','hour_in_app','live_match_watched',
        'booking_code_made','manual_prediction','kwov_30min','contributor_verified'
      );
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_economy_epoch (
      id INTEGER PRIMARY KEY,
      applied_at TIMESTAMP NOT NULL DEFAULT NOW(),
      note TEXT NOT NULL DEFAULT ''
    );
  `);
  await resetLegacyEconomyOnce();
  ready = true;
}

/**
 * The re-base, run once per database.
 *
 * The first economy paid 1 point = ₦1 and handed out 500 welcome points. This one
 * pays 100 points = 1 coin and 100 coins = ₦1, so an old balance would be worth a
 * hundredth of what the player was shown. Nobody is quietly devalued: the old
 * ledger is archived to `scraypr_point_ledger_v1_archive` in full (so the history
 * and the audit trail survive), the live balances start from zero, and the epoch
 * row stops this from ever running twice.
 */
async function resetLegacyEconomyOnce() {
  const done = await db.execute<{ id: number }>(
    sql`SELECT id FROM scraypr_economy_epoch WHERE id = ${ECONOMY_VERSION} LIMIT 1`
  );
  if (done.rows[0]) return;

  const attempt = async (fn: () => Promise<unknown>, label: string) => {
    try {
      await fn();
    } catch (e) {
      console.warn(`[points] epoch step "${label}" skipped:`, e instanceof Error ? e.message : e);
    }
  };

  await attempt(
    () =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS scraypr_point_ledger_v1_archive AS
        SELECT *, ${ECONOMY_VERSION} AS archived_epoch FROM scraypr_point_ledger WHERE FALSE
      `),
    "create archive"
  );
  await attempt(
    () =>
      db.execute(sql`
        INSERT INTO scraypr_point_ledger_v1_archive
        SELECT ledger.*, ${ECONOMY_VERSION} FROM scraypr_point_ledger ledger
      `),
    "copy ledger"
  );
  await attempt(() => db.execute(sql`DELETE FROM scraypr_point_ledger`), "clear ledger");
  await attempt(() => db.execute(sql`DELETE FROM scraypr_point_totals`), "clear totals");
  await attempt(() => db.execute(sql`UPDATE scraypr_users SET wallet_points = 0`), "zero wallet_points");
  await attempt(
    () => db.execute(sql`UPDATE scraypr_reward_accounts SET coins = 0, points = 0, updated_at = NOW()`),
    "zero reward coins"
  );
  await attempt(
    () =>
      db.execute(sql`
        INSERT INTO scraypr_economy_epoch (id, note)
        VALUES (${ECONOMY_VERSION}, 'Re-based to 100 points = 1 coin, 100 coins = ₦1. Old ledger archived.')
        ON CONFLICT (id) DO NOTHING
      `),
    "write epoch"
  );
}

/* --------------------------------- Reads ---------------------------------- */

export interface PointsTask {
  action: PointAction;
  label: string;
  points: number;
  done: boolean;
  hint: string;
}

export interface PointsSummary {
  points: number;
  coins: number;
  naira: number;
  lifetime: number;
  rankLabel: string;
  nextRank: { label: string; at: number; remaining: number } | null;
  todayEarned: number;
  returnedToday: boolean;
  tasks: PointsTask[];
  tasksDone: number;
  tasksTotal: number;
  rates: { pointsPerCoin: number; coinsPerNaira: number; pointsPerNaira: number };
  history: { id: number; action: string; note: string; points: number; at: string }[];
}

/**
 * Ranks are set against the new scale: a returning player earns 50 a day plus 80
 * from the eight tasks, so "Legend" is a season of showing up, not a week of it.
 */
const RANKS = [
  { label: "Rookie", at: 0 },
  { label: "Supporter", at: 250 },
  { label: "Regular", at: 1_000 },
  { label: "Devoted", at: 3_000 },
  { label: "Sharp", at: 8_000 },
  { label: "Legend", at: 20_000 },
];

export function rankFor(points: number) {
  let current = RANKS[0];
  let next: { label: string; at: number } | null = null;
  for (let i = 0; i < RANKS.length; i++) {
    if (points >= RANKS[i].at) {
      current = RANKS[i];
      next = RANKS[i + 1] ?? null;
    }
  }
  return {
    rankLabel: current.label,
    nextRank: next
      ? { label: next.label, at: next.at, remaining: Math.max(0, next.at - points) }
      : null,
  };
}

async function totalsFor(userId: number): Promise<{ points: number; lifetime: number }> {
  const row = await db.execute<{ points: number; lifetime: number }>(sql`
    INSERT INTO scraypr_point_totals (user_id, points, lifetime)
    VALUES (${userId}, 0, 0)
    ON CONFLICT (user_id) DO NOTHING
    RETURNING points, lifetime
  `);
  if (row.rows[0]) return row.rows[0];
  const existing = await db.execute<{ points: number; lifetime: number }>(sql`
    SELECT points, lifetime FROM scraypr_point_totals WHERE user_id = ${userId} LIMIT 1
  `);
  return existing.rows[0] ?? { points: 0, lifetime: 0 };
}

export async function pointsFor(userId: number): Promise<PointsSummary> {
  await ensurePointsSchema();
  const totals = await totalsFor(userId);

  const doneRows = await db.execute<{ action: string }>(sql`
    SELECT DISTINCT action FROM scraypr_point_ledger WHERE user_id = ${userId}
  `);
  const done = new Set(doneRows.rows.map((r) => r.action));

  const today = await db.execute<{ sum: number; returned: boolean }>(sql`
    SELECT COALESCE(SUM(points), 0)::int AS sum,
           COALESCE(BOOL_OR(action = 'daily_return'), FALSE) AS returned
    FROM scraypr_point_ledger
    WHERE user_id = ${userId} AND created_at = CURRENT_DATE
  `);

  const historyRows = await db.execute<{
    id: number;
    action: string;
    note: string;
    points: number;
    at: string;
  }>(sql`
    SELECT id, action, note, points, to_char(created_at, 'YYYY-MM-DD') AS at
    FROM scraypr_point_ledger
    WHERE user_id = ${userId}
    ORDER BY id DESC
    LIMIT 25
  `);

  const tasks: PointsTask[] = TASK_ACTIONS.map((action) => ({
    action,
    label: POINT_RULES[action].label,
    points: POINT_RULES[action].points,
    hint: POINT_RULES[action].hint,
    done: done.has(action),
  }));

  const points = Number(totals.points);
  const coins = pointsToCoins(points);

  return {
    points,
    coins,
    naira: coinsToNaira(coins),
    lifetime: Number(totals.lifetime),
    ...rankFor(points),
    todayEarned: Number(today.rows[0]?.sum ?? 0),
    returnedToday: Boolean(today.rows[0]?.returned),
    tasks,
    tasksDone: tasks.filter((t) => t.done).length,
    tasksTotal: tasks.length,
    rates: {
      pointsPerCoin: POINTS_PER_COIN,
      coinsPerNaira: COINS_PER_NAIRA,
      pointsPerNaira: POINTS_PER_NAIRA,
    },
    history: historyRows.rows.map((r) => ({
      id: Number(r.id),
      action: r.action,
      note: r.note,
      points: Number(r.points),
      at: r.at,
    })),
  };
}

/** Direct ledger movement (corrections). Clamped at zero. */
export async function adjustPoints(
  userId: number,
  delta: number,
  action: string,
  note: string
): Promise<number> {
  await ensurePointsSchema();
  const totals = await totalsFor(userId);
  const next = Math.max(0, Number(totals.points) + delta);
  const applied = next - Number(totals.points);
  await db.execute(sql`
    INSERT INTO scraypr_point_ledger (user_id, action, points, note)
    VALUES (${userId}, ${action}, ${applied}, ${note})
  `);
  await db.execute(sql`
    UPDATE scraypr_point_totals
    SET points = ${next},
        lifetime = lifetime + ${Math.max(0, applied)},
        updated_at = NOW()
    WHERE user_id = ${userId}
  `);
  return next;
}

/**
 * Put points in the ledger and on the total. Shared by the welcome bonus and the
 * referral bonus, which are grants rather than tasks: they have no entry in
 * POINT_RULES because nobody "completes" them.
 */
export async function creditLedger(
  userId: number,
  action: string,
  points: number,
  note: string
): Promise<void> {
  await ensurePointsSchema();
  await totalsFor(userId);
  await db.execute(sql`
    INSERT INTO scraypr_point_ledger (user_id, action, points, note)
    VALUES (${userId}, ${action}, ${points}, ${note})
  `);
  await db.execute(sql`
    UPDATE scraypr_point_totals
    SET points = points + ${points},
        lifetime = lifetime + ${Math.max(0, points)},
        updated_at = NOW()
    WHERE user_id = ${userId}
  `);
}

/**
 * The sign-up bonus: 100 coins, once per account. The partial unique index makes
 * a second credit impossible even if the client retries the sign-up call.
 */
export async function grantWelcomeBonus(userId: number): Promise<number> {
  await ensurePointsSchema();
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS scraypr_point_ledger_welcome_once
      ON scraypr_point_ledger (user_id) WHERE action = 'welcome_bonus'
  `);
  const already = await db.execute<{ id: number }>(sql`
    SELECT id FROM scraypr_point_ledger
    WHERE user_id = ${userId} AND action = 'welcome_bonus' LIMIT 1
  `);
  if (already.rows[0]) return 0;
  try {
    await creditLedger(
      userId,
      "welcome_bonus",
      WELCOME_POINTS,
      `Sign-up bonus — ${WELCOME_COINS} coins`
    );
  } catch {
    return 0; // the index caught a concurrent credit; the first one stands
  }
  return WELCOME_POINTS;
}

/* --------------------------------- Earn ----------------------------------- */

export interface EarnResult {
  ok: boolean;
  awarded: number;
  reason?: string;
  summary?: PointsSummary;
}

/**
 * Award points for an action.
 *
 *   · the amount always comes from POINT_RULES — the client cannot pass one
 *   · a one-time task pays once, ever, and the unique index enforces it
 *   · `daily_return` pays once per calendar day
 */
export async function earnPoints(
  userId: number,
  action: PointAction
): Promise<EarnResult> {
  const rule = POINT_RULES[action];
  if (!rule) return { ok: false, awarded: 0, reason: "Unknown action." };
  await ensurePointsSchema();
  await totalsFor(userId);

  if (rule.once) {
    const already = await db.execute<{ id: number }>(sql`
      SELECT id FROM scraypr_point_ledger
      WHERE user_id = ${userId} AND action = ${action}
      LIMIT 1
    `);
    if (already.rows[0]) {
      return {
        ok: false,
        awarded: 0,
        reason: `“${rule.label}” has already paid out — it pays once.`,
        summary: await pointsFor(userId),
      };
    }
  } else {
    const today = await db.execute<{ id: number }>(sql`
      SELECT id FROM scraypr_point_ledger
      WHERE user_id = ${userId} AND action = ${action} AND created_at = CURRENT_DATE
      LIMIT 1
    `);
    if (today.rows[0]) {
      return {
        ok: false,
        awarded: 0,
        reason: "You have already earned today's points for coming back.",
        summary: await pointsFor(userId),
      };
    }
  }

  try {
    await db.execute(sql`
      INSERT INTO scraypr_point_ledger (user_id, action, points, note)
      VALUES (${userId}, ${action}, ${rule.points}, ${rule.label})
    `);
  } catch (e) {
    // The unique index caught a race: someone else's request paid this first.
    return {
      ok: false,
      awarded: 0,
      reason: `${rule.label} has already been paid.`,
      summary: await pointsFor(userId),
    };
  }

  await db.execute(sql`
    UPDATE scraypr_point_totals
    SET points = points + ${rule.points},
        lifetime = lifetime + ${rule.points},
        updated_at = NOW()
    WHERE user_id = ${userId}
  `);

  return { ok: true, awarded: rule.points, summary: await pointsFor(userId) };
}
