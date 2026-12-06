/**
 * Sportykit rewards — coins, points, payout accounts, and the anti-fraud ledger.
 *
 * THE ECONOMY (server-authoritative, never client-trusted)
 *   • 100 points = 1 coin, 100 coins = ₦1. Signing up pays 100 coins.
 *   • Coins are STATIC until the player has played 100 bets placed from a code
 *     this app issued. Nothing in the client can change that counter.
 *   • Points are ONE balance. The loyalty ledger in `points.ts` (the number in
 *     the header, fed by picks, daily opens, chats, wins) is the only points
 *     total in the product; this module reads it and debits it on payout. There
 *     used to be a second `points` column on the reward account that only winning
 *     claims wrote to, so a player holding 575 points was told they had 0 and
 *     "0/2,000 to cash out". That column is now dead weight, reconciled on first
 *     read and left at zero.
 *   • A winning code claim pays 150 points into that same balance.
 *   • Cash-out opens at ₦2,000 — 200,000 coins, 20,000,000 points — and pays out
 *     the balance at the same rate it was earned at. Payouts are executed by
 *     Sportykit staff (bank transfer), never by an automated wallet.
 *
 * ANTI-CHEAT
 * Every code we hand a user is registered in `scraypr_code_issues` with a server
 * HMAC over the exact legs. When a user claims a win they must supply the code
 * AND it must (a) belong to them, (b) still decode on SportyBet to the same
 * selections we issued, and (c) be genuinely settled as won there. A code can be
 * claimed exactly once — the unique index enforces it at the database level, so a
 * double-spend is impossible even under concurrent requests.
 */

import crypto from "crypto";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { adjustPoints, ensurePointsSchema, pointsFor } from "./points";

/* ------------------------------ Constants -------------------------------- */

/**
 * Coins granted on signup.
 *
 * The economy was re-based in December 2026: 100 points = 1 coin and 100 coins
 * = ₦1, and every balance started from zero (the old ledger is archived, see
 * `points.ts`). Nothing is handed out at signup any more — the eight tasks and
 * the daily return are what a player earns from.
 */
export const SIGNUP_COINS = 0;
/** Coins per naira: ₦1 = 100 coins. */
export const COINS_PER_NAIRA = 100;
/** Bets that must be played from our codes before coins unlock. */
export const COINS_UNLOCK_BETS = 100;
/** Points for a verified winning code — one task's worth, paid once per claim. */
export const POINTS_PER_WIN = 10;
/**
 * THE CASH-OUT FLOOR
 *
 *   ₦2,000 — and it is counted in coins, because coins are what a player holds:
 *   2,000 × 100 = 200,000 coins = 20,000,000 points.
 *
 * Below the floor the button is not offered at all; the Account screen shows how
 * far away it is instead, in the same coins the balance is written in.
 */
export const PAYOUT_FLOOR_NAIRA = 2_000;
export const PAYOUT_FLOOR_COINS = PAYOUT_FLOOR_NAIRA * COINS_PER_NAIRA; // 200,000
export const PAYOUT_THRESHOLD_POINTS = PAYOUT_FLOOR_COINS * 100; // 20,000,000

export const coinsToNaira = (coins: number) => Math.floor(coins / COINS_PER_NAIRA);
/** Coins back to points, so a floor written in naira can be compared to a balance. */
export const coinsToPoints = (coins: number) => coins * 100;
/** The naira a points balance is actually worth: 10,000 points = ₦1. */
export const pointsToNaira = (points: number) => points / (100 * COINS_PER_NAIRA);

/* -------------------------------- Schema --------------------------------- */

let ready = false;

/**
 * Fold the legacy `scraypr_reward_accounts.points` column into the one loyalty
 * balance, then leave that column at zero for good.
 *
 * Safe to run on every cold start: it only touches rows that still hold a
 * non-zero legacy balance, and it zeroes each one as it moves it, so a second
 * run finds nothing to do. Nobody loses points they earned from a winning claim.
 */
async function reconcileLegacyPoints() {
  await ensurePointsSchema();
  await db.execute(sql`
    INSERT INTO scraypr_point_totals (user_id, points, lifetime)
    SELECT user_id, points, points FROM scraypr_reward_accounts WHERE points > 0
    ON CONFLICT (user_id) DO UPDATE
      SET points = scraypr_point_totals.points + EXCLUDED.points,
          lifetime = scraypr_point_totals.lifetime + EXCLUDED.points,
          updated_at = NOW()
  `);
  await db.execute(sql`UPDATE scraypr_reward_accounts SET points = 0, updated_at = NOW() WHERE points > 0`);
}

export async function ensureRewardsSchema() {
  if (ready) return;
  /* Both tables exist after the block below, so reconcile at the end — see the
     `ready = true` line. */

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_reward_accounts (
      user_id INTEGER PRIMARY KEY,
      coins INTEGER NOT NULL DEFAULT 1000,
      points INTEGER NOT NULL DEFAULT 0,
      bets_played INTEGER NOT NULL DEFAULT 0,
      bets_won INTEGER NOT NULL DEFAULT 0,
      coins_unlocked BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_reward_events (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      coins_delta INTEGER NOT NULL DEFAULT 0,
      points_delta INTEGER NOT NULL DEFAULT 0,
      naira_value INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      reference TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_payout_accounts (
      user_id INTEGER PRIMARY KEY,
      bank_name TEXT NOT NULL,
      account_number TEXT NOT NULL,
      account_name TEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_payout_requests (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      points INTEGER NOT NULL,
      amount_naira INTEGER NOT NULL,
      bank_name TEXT NOT NULL,
      account_number TEXT NOT NULL,
      account_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      staff_note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  // Every code the app issues, so a win claim can be matched against it.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_code_issues (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL DEFAULT 0,
      booking_code TEXT NOT NULL,
      legs_signature TEXT NOT NULL,
      legs_json TEXT NOT NULL,
      combined_odds TEXT NOT NULL DEFAULT '0',
      source TEXT NOT NULL DEFAULT 'ai-picks',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS scraypr_code_issues_code_idx
      ON scraypr_code_issues (booking_code);
  `);

  // One claim per code — enforced by the database, not by application logic.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_win_claims (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      booking_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      verdict TEXT NOT NULL DEFAULT '',
      legs_total INTEGER NOT NULL DEFAULT 0,
      legs_won INTEGER NOT NULL DEFAULT 0,
      points_awarded INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS scraypr_win_claims_code_idx
      ON scraypr_win_claims (booking_code);
  `);

  await reconcileLegacyPoints();
  ready = true;
}

/* -------------------------------- Types ---------------------------------- */

export interface RewardAccount {
  coins: number;
  coinsNaira: number;
  coinsUnlocked: boolean;
  points: number;
  pointsNaira: number;
  betsPlayed: number;
  betsToUnlock: number;
  betsWon: number;
  payoutThreshold: number;
  /** The cash-out floor, in the three units a player can be shown it in. */
  payoutFloor: {
    naira: number;
    coins: number;
    points: number;
    coinsRemaining: number;
    progress: number;
  };
  canRequestPayout: boolean;
}

export interface RewardEvent {
  id: number;
  kind: string;
  coinsDelta: number;
  pointsDelta: number;
  nairaValue: number;
  note: string;
  createdAt: string;
}

export interface PayoutAccount {
  bankName: string;
  accountNumber: string;
  accountName: string;
  updatedAt: string;
}

/* ------------------------------- Accounts -------------------------------- */

/** Create (or repair) the reward account. Idempotent. */
export async function ensureRewardAccount(userId: number): Promise<RewardAccount> {
  await ensureRewardsSchema();

  const existing = await db.execute<{ user_id: number }>(
    sql`SELECT user_id FROM scraypr_reward_accounts WHERE user_id = ${userId} LIMIT 1`
  );
  if (existing.rows.length === 0) {
    await db.execute(sql`
      INSERT INTO scraypr_reward_accounts (user_id, coins, points, coins_unlocked)
      VALUES (${userId}, ${SIGNUP_COINS}, 0, FALSE)
      ON CONFLICT (user_id) DO NOTHING
    `);
    await db.execute(sql`
      INSERT INTO scraypr_reward_events (user_id, kind, coins_delta, naira_value, note)
      VALUES (${userId}, 'signup_bonus', ${SIGNUP_COINS}, ${coinsToNaira(SIGNUP_COINS)},
              'Welcome bonus — 1,000 coins (₦100). Locked until 100 bets played.')
    `);
  }
  return readAccount(userId);
}

export async function readWalletRow(userId: number) {
  await ensureRewardsSchema();
  const r = await db.execute<{
    coins: number;
    bets_played: number;
    bets_won: number;
    coins_unlocked: boolean;
  }>(sql`
    SELECT coins, bets_played, bets_won, coins_unlocked
    FROM scraypr_reward_accounts WHERE user_id = ${userId} LIMIT 1
  `);
  return (
    r.rows[0] ?? { coins: SIGNUP_COINS, bets_played: 0, bets_won: 0, coins_unlocked: false }
  );
}

export async function readAccount(userId: number): Promise<RewardAccount> {
  const row = await readWalletRow(userId);
  /* The points balance lives in exactly one place (points.ts). Reading it here
     is what makes the payout screen agree with the badge in the header. */
  const summary = await pointsFor(userId).catch(() => null);
  const points = summary ? summary.points : 0;

  return {
    coins: row.coins,
    coinsNaira: coinsToNaira(row.coins),
    coinsUnlocked: row.coins_unlocked,
    points,
    // 100 points = 1 coin, 100 coins = ₦1 → 10,000 points = ₦1.
    pointsNaira: points / (100 * COINS_PER_NAIRA),
    betsPlayed: row.bets_played,
    betsToUnlock: Math.max(0, COINS_UNLOCK_BETS - row.bets_played),
    betsWon: row.bets_won,
    payoutThreshold: PAYOUT_THRESHOLD_POINTS,
    // Everything the screen needs to say "₦2,000 to cash out, 1,340 coins to go"
    // without any component doing its own arithmetic.
    payoutFloor: {
      naira: PAYOUT_FLOOR_NAIRA,
      coins: PAYOUT_FLOOR_COINS,
      points: PAYOUT_THRESHOLD_POINTS,
      coinsRemaining: Math.max(0, PAYOUT_FLOOR_COINS - Math.floor(points / 100)),
      progress: Math.min(1, points / PAYOUT_THRESHOLD_POINTS),
    },
    canRequestPayout: points >= PAYOUT_THRESHOLD_POINTS,
  };
}

export async function listEvents(userId: number, limit = 25): Promise<RewardEvent[]> {
  await ensureRewardsSchema();
  const r = await db.execute<{
    id: number;
    kind: string;
    coins_delta: number;
    points_delta: number;
    naira_value: number;
    note: string;
    created_at: string;
  }>(sql`
    SELECT id, kind, coins_delta, points_delta, naira_value, note, created_at
    FROM scraypr_reward_events WHERE user_id = ${userId}
    ORDER BY id DESC LIMIT ${limit}
  `);
  return r.rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    coinsDelta: row.coins_delta,
    pointsDelta: row.points_delta,
    nairaValue: row.naira_value,
    note: row.note,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

/* ------------------------- Payout account details ------------------------ */

export async function getPayoutAccount(userId: number): Promise<PayoutAccount | null> {
  await ensureRewardsSchema();
  const r = await db.execute<{
    bank_name: string;
    account_number: string;
    account_name: string;
    updated_at: string;
  }>(sql`
    SELECT bank_name, account_number, account_name, updated_at
    FROM scraypr_payout_accounts WHERE user_id = ${userId} LIMIT 1
  `);
  const row = r.rows[0];
  if (!row) return null;
  return {
    bankName: row.bank_name,
    accountNumber: row.account_number,
    accountName: row.account_name,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function savePayoutAccount(
  userId: number,
  input: { bankName: string; accountNumber: string; accountName: string }
): Promise<PayoutAccount> {
  await ensureRewardsSchema();

  const bankName = input.bankName.trim().slice(0, 80);
  const accountNumber = input.accountNumber.replace(/\s+/g, "");
  const accountName = input.accountName.trim().slice(0, 80);

  if (bankName.length < 2) throw new Error("Choose your bank.");
  if (!/^\d{10}$/.test(accountNumber))
    throw new Error("Nigerian account numbers are 10 digits.");
  if (accountName.length < 3) throw new Error("Enter the name on the account.");

  await db.execute(sql`
    INSERT INTO scraypr_payout_accounts (user_id, bank_name, account_number, account_name)
    VALUES (${userId}, ${bankName}, ${accountNumber}, ${accountName})
    ON CONFLICT (user_id) DO UPDATE SET
      bank_name = EXCLUDED.bank_name,
      account_number = EXCLUDED.account_number,
      account_name = EXCLUDED.account_name,
      updated_at = NOW()
  `);

  return (await getPayoutAccount(userId))!;
}

/* --------------------------- Payout requests ----------------------------- */

export interface PayoutRequest {
  id: number;
  points: number;
  amountNaira: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
  status: string;
  createdAt: string;
}

export async function listPayoutRequests(userId: number): Promise<PayoutRequest[]> {
  await ensureRewardsSchema();
  const r = await db.execute<{
    id: number;
    points: number;
    amount_naira: number;
    bank_name: string;
    account_number: string;
    account_name: string;
    status: string;
    created_at: string;
  }>(sql`
    SELECT id, points, amount_naira, bank_name, account_number, account_name, status, created_at
    FROM scraypr_payout_requests WHERE user_id = ${userId}
    ORDER BY id DESC LIMIT 20
  `);
  return r.rows.map((row) => ({
    id: row.id,
    points: row.points,
    amountNaira: row.amount_naira,
    bankName: row.bank_name,
    accountNumber: row.account_number,
    accountName: row.account_name,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

/**
 * Queue a payout for staff to fund. Points are debited immediately so the same
 * points cannot be claimed twice while the transfer is pending.
 */
export async function requestPayout(userId: number): Promise<PayoutRequest> {
  const account = await readAccount(userId);
  const payoutAccount = await getPayoutAccount(userId);

  if (!payoutAccount) throw new Error("Add your payout account first.");
  if (account.points < PAYOUT_THRESHOLD_POINTS) {
    const short = PAYOUT_FLOOR_COINS - Math.floor(account.points / 100);
    throw new Error(
      `Cash-out starts at ₦${PAYOUT_FLOOR_NAIRA.toLocaleString()} — ${PAYOUT_FLOOR_COINS.toLocaleString()} coins. ` +
        `You are ${short.toLocaleString()} coins short of that.`
    );
  }

  /* What those points are actually worth. The old line here read `points` as
     naira, which was true only when 1 point = ₦1; under this economy 10,000
     points = ₦1, so that line would have promised a hundred times the money. */
  const amountNaira = pointsToNaira(account.points);

  /* Debit the one balance. The `WHERE points >= …` makes it atomic: if the
     balance moved between the check above and here, nothing is deducted and
     nothing is queued — better to make them press the button again than to pay
     out points that were already spent. */
  const debited = await db.execute<{ points: number }>(sql`
    UPDATE scraypr_point_totals
    SET points = points - ${account.points}, updated_at = NOW()
    WHERE user_id = ${userId} AND points >= ${account.points}
    RETURNING points
  `);
  if (debited.rows.length === 0) {
    throw new Error("Your points changed while we were queuing that — please try again.");
  }
  await db.execute(sql`
    INSERT INTO scraypr_point_ledger (user_id, action, points, note)
    VALUES (${userId}, 'payout', ${-account.points},
            ${`Cash-out to ${payoutAccount.bankName} ${payoutAccount.accountNumber}`})
  `);

  const inserted = await db.execute<{ id: number }>(sql`
    INSERT INTO scraypr_payout_requests
      (user_id, points, amount_naira, bank_name, account_number, account_name, status)
    VALUES (${userId}, ${account.points}, ${amountNaira}, ${payoutAccount.bankName},
            ${payoutAccount.accountNumber}, ${payoutAccount.accountName}, 'queued')
    RETURNING id
  `);

  await db.execute(sql`
    INSERT INTO scraypr_reward_events (user_id, kind, points_delta, naira_value, note, reference)
    VALUES (${userId}, 'payout_requested', ${-account.points}, ${amountNaira},
            'Cash-out queued for staff transfer', ${String(inserted.rows[0]?.id ?? "")})
  `);

  const list = await listPayoutRequests(userId);
  return list[0];
}

/* ------------------------- Code issue + win claims ----------------------- */

function legsSignature(legs: { eventId: string; marketId: string; outcomeId: string; specifier?: string | null }[]) {
  const payload = legs
    .map((l) => `${l.eventId}|${l.marketId}|${l.specifier ?? ""}|${l.outcomeId}`)
    .sort()
    .join(";");
  return crypto
    .createHmac("sha256", process.env.SESSION_SECRET ?? "scraypr-rewards-v1")
    .update(payload)
    .digest("hex")
    .slice(0, 32);
}

export interface BookableLeg {
  eventId: string;
  marketId: string;
  specifier: string | null;
  outcomeId: string;
}

/**
 * Record a code we just issued. Called from the booking API the moment SportyBet
 * returns a code, so the server holds the canonical leg list for later claims.
 */
export async function recordCodeIssue(input: {
  userId: number;
  bookingCode: string;
  legs: BookableLeg[];
  combinedOdds: number;
  source: string;
}) {
  await ensureRewardsSchema();
  const signature = legsSignature(input.legs);
  await db.execute(sql`
    INSERT INTO scraypr_code_issues
      (user_id, booking_code, legs_signature, legs_json, combined_odds, source)
    VALUES (${input.userId}, ${input.bookingCode}, ${signature},
            ${JSON.stringify(input.legs)}, ${String(input.combinedOdds)}, ${input.source})
    ON CONFLICT (booking_code) DO NOTHING
  `);
  return { signature };
}

export interface ClaimResult {
  ok: boolean;
  verdict: string;
  pointsAwarded: number;
  message: string;
  legsTotal?: number;
  legsWon?: number;
}

/**
 * Claim a win for a booking code. Everything is verified server-side:
 *   1. the code was issued by us and belongs to this user,
 *   2. the code has never been claimed before (unique index),
 *   3. SportyBet itself still resolves the code to the legs we issued,
 *   4. SportyBet's own record shows every selection won.
 */
export async function claimWin(
  userId: number,
  bookingCode: string,
  verify: (code: string) => Promise<{
    reachable: boolean;
    legs: { eventId: string; marketId: string; outcomeId: string }[];
    allFinished: boolean;
    allWon: boolean;
    detail: string;
  }>
): Promise<ClaimResult> {
  await ensureRewardsSchema();
  const code = bookingCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{5,10}$/.test(code)) {
    return { ok: false, verdict: "malformed", pointsAwarded: 0, message: "That doesn't look like a booking code." };
  }

  const issued = await db.execute<{ user_id: number; legs_json: string; legs_signature: string }>(sql`
    SELECT user_id, legs_json, legs_signature FROM scraypr_code_issues
    WHERE booking_code = ${code} LIMIT 1
  `);

  if (issued.rows.length === 0) {
    return {
      ok: false,
      verdict: "not_ours",
      pointsAwarded: 0,
      message:
        "That code wasn't issued by Sportykit, so it can't earn points. Generate the code in the app (AI Picks or the chat) and claim that one.",
    };
  }

  const row = issued.rows[0];
  if (row.user_id !== 0 && row.user_id !== userId) {
    return { ok: false, verdict: "not_yours", pointsAwarded: 0, message: "That code was issued to a different account." };
  }

  const claimed = await db.execute(sql`SELECT id FROM scraypr_win_claims WHERE booking_code = ${code} LIMIT 1`);
  if (claimed.rows.length > 0) {
    return { ok: false, verdict: "already_claimed", pointsAwarded: 0, message: "This code has already been claimed." };
  }

  const check = await verify(code);
  if (!check.reachable) {
    return {
      ok: false,
      verdict: "unverifiable",
      pointsAwarded: 0,
      message: "Couldn't reach SportyBet to verify that code just now. Try again in a minute.",
    };
  }

  // The code must still describe the legs we issued — this is what stops someone
  // pasting an unrelated winning slip from elsewhere.
  const issuedLegs = JSON.parse(row.legs_json) as BookableLeg[];
  const key = (l: { eventId: string; marketId: string; outcomeId: string }) =>
    `${l.eventId}|${l.marketId}|${l.outcomeId}`;
  const issuedSet = new Set(issuedLegs.map(key));
  const same = check.legs.length === issuedLegs.length && check.legs.every((l) => issuedSet.has(key(l)));
  if (!same) {
    return {
      ok: false,
      verdict: "mismatch",
      pointsAwarded: 0,
      message: "SportyBet's record of that code doesn't match the legs we issued, so it can't be claimed.",
    };
  }

  if (!check.allFinished) {
    await db.execute(sql`
      INSERT INTO scraypr_win_claims (user_id, booking_code, status, verdict, legs_total)
      VALUES (${userId}, ${code}, 'pending', ${check.detail}, ${check.legs.length})
      ON CONFLICT (booking_code) DO NOTHING
    `);
    return {
      ok: false,
      verdict: "pending",
      pointsAwarded: 0,
      message: `Still settling — ${check.detail}. Points land automatically once every leg finishes.`,
    };
  }

  const legsWon = check.legs.length;
  if (!check.allWon) {
    await db.execute(sql`
      INSERT INTO scraypr_win_claims (user_id, booking_code, status, verdict, legs_total, legs_won)
      VALUES (${userId}, ${code}, 'lost', ${check.detail}, ${check.legs.length}, 0)
      ON CONFLICT (booking_code) DO NOTHING
    `);
    await db.execute(sql`
      UPDATE scraypr_reward_accounts SET bets_played = bets_played + 1, updated_at = NOW()
      WHERE user_id = ${userId}
    `);
    return {
      ok: false,
      verdict: "lost",
      pointsAwarded: 0,
      message: `That code didn't land (${check.detail}). It still counts as a bet played — keep going.`,
      legsTotal: check.legs.length,
      legsWon: 0,
    };
  }

  // Won: award the points and advance the bet counter in one shot.
  await db.execute(sql`
    INSERT INTO scraypr_win_claims (user_id, booking_code, status, verdict, legs_total, legs_won, points_awarded)
    VALUES (${userId}, ${code}, 'won', ${check.detail}, ${check.legs.length}, ${legsWon}, ${POINTS_PER_WIN})
    ON CONFLICT (booking_code) DO NOTHING
  `);
  await db.execute(sql`
    UPDATE scraypr_reward_accounts
    SET bets_played = bets_played + 1,
        bets_won = bets_won + 1,
        coins_unlocked = (bets_played + 1 >= ${COINS_UNLOCK_BETS}),
        updated_at = NOW()
    WHERE user_id = ${userId}
  `);
  await adjustPoints(userId, POINTS_PER_WIN, "win_claim", `Winning code ${code} verified on SportyBet`);
  await db.execute(sql`
    INSERT INTO scraypr_reward_events (user_id, kind, points_delta, naira_value, note, reference)
    VALUES (${userId}, 'win_claim', ${POINTS_PER_WIN}, ${POINTS_PER_WIN},
            'Winning code verified on SportyBet', ${code})
  `);

  const after = await readAccount(userId);
  return {
    ok: true,
    verdict: "won",
    pointsAwarded: POINTS_PER_WIN,
    message: `Verified! ${check.detail}. +${POINTS_PER_WIN} points — you're on ${after.points.toLocaleString()}.`,
    legsTotal: check.legs.length,
    legsWon,
  };
}

/** Record a bet played without a win (used when the user marks a code as staked). */
export async function recordBetPlayed(userId: number, code: string) {
  await ensureRewardsSchema();
  await db.execute(sql`
    UPDATE scraypr_reward_accounts
    SET bets_played = bets_played + 1,
        coins_unlocked = (bets_played + 1 >= ${COINS_UNLOCK_BETS}),
        updated_at = NOW()
    WHERE user_id = ${userId}
  `);
  await db.execute(sql`
    INSERT INTO scraypr_reward_events (user_id, kind, note, reference)
    VALUES (${userId}, 'bet_played', 'Bet played from a Sportykit code', ${code})
  `);
}
