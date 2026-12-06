/**
 * Invite a friend, both sides get something.
 *
 * The friend is promised 100 coins on the welcome screen and gets them the moment
 * the account exists (see `grantWelcomeBonus`). The person who invited is paid
 * 2 000 coins per friend who actually joins — once per friend, forever, enforced
 * by a unique index rather than by the code that happens to run first.
 *
 * Codes are per-account and stored, not derived from a username, so renaming an
 * account never breaks a link somebody has already shared.
 */

import { db } from "@/db";
import { sql } from "drizzle-orm";
import {
  coinLabel,
  creditLedger,
  POINTS_PER_COIN,
  REFERRAL_CAP,
  REFERRAL_COINS,
  REFERRAL_POINTS,
} from "./points";

let ready = false;

export async function ensureReferralSchema() {
  if (ready) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_invites (
      user_id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_referrals (
      id SERIAL PRIMARY KEY,
      referrer_id INTEGER NOT NULL,
      referred_id INTEGER NOT NULL UNIQUE,
      code TEXT NOT NULL,
      points INTEGER NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS scraypr_referrals_referrer
      ON scraypr_referrals (referrer_id)
  `);
  ready = true;
}

/** A short, human-readable code: no vowels to avoid spelling accidents. */
function makeCode(): string {
  const alphabet = "23456789bcdfghjkmnpqrstvwxyz";
  let out = "";
  for (let i = 0; i < 7; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export interface InviteInfo {
  code: string;
  path: string;
  joined: number;
  coinsEarned: number;
  coinsPerFriend: number;
  cap: number;
}

/** This account's invite code, created on first ask. */
export async function inviteFor(userId: number): Promise<InviteInfo> {
  await ensureReferralSchema();
  const existing = await db.execute<{ code: string }>(sql`
    SELECT code FROM scraypr_invites WHERE user_id = ${userId} LIMIT 1
  `);
  let code = existing.rows[0]?.code;
  if (!code) {
    for (let attempt = 0; attempt < 20 && !code; attempt++) {
      const candidate = makeCode();
      try {
        const made = await db.execute<{ code: string }>(sql`
          INSERT INTO scraypr_invites (user_id, code)
          VALUES (${userId}, ${candidate})
          ON CONFLICT (user_id) DO NOTHING
          RETURNING code
        `);
        code = made.rows[0]?.code;
        if (!code) {
          const again = await db.execute<{ code: string }>(sql`
            SELECT code FROM scraypr_invites WHERE user_id = ${userId} LIMIT 1
          `);
          code = again.rows[0]?.code;
        }
      } catch {
        // code collision with another account: try another one
      }
    }
  }
  const stats = await db.execute<{ joined: number; points: number }>(sql`
    SELECT COUNT(*)::int AS joined, COALESCE(SUM(points), 0)::int AS points
    FROM scraypr_referrals WHERE referrer_id = ${userId}
  `);
  const joined = Number(stats.rows[0]?.joined ?? 0);
  return {
    code: code ?? "",
    path: code ? `/invite/${code}` : "/",
    joined,
    coinsEarned: Number(stats.rows[0]?.points ?? 0) / POINTS_PER_COIN,
    coinsPerFriend: REFERRAL_COINS,
    cap: REFERRAL_CAP,
  };
}

/** Whose link is this? */
export async function inviterForCode(code: string): Promise<number | null> {
  await ensureReferralSchema();
  const clean = String(code || "").trim().toLowerCase();
  if (!clean) return null;
  const found = await db.execute<{ user_id: number }>(sql`
    SELECT user_id FROM scraypr_invites WHERE LOWER(code) = ${clean} LIMIT 1
  `);
  const id = found.rows[0]?.user_id;
  return typeof id === "number" ? id : null;
}

export interface ReferralResult {
  ok: boolean;
  awarded: number;
  reason?: string;
}

/**
 * Pay the inviter for a friend who has just joined.
 *
 * Called after the new account exists. It never throws: a referral that cannot be
 * paid must not cost somebody the account they just created.
 */
export async function payReferral(
  code: string | null | undefined,
  newUserId: number
): Promise<ReferralResult> {
  try {
    if (!code) return { ok: false, awarded: 0, reason: "No invite code." };
    await ensureReferralSchema();
    const referrerId = await inviterForCode(code);
    if (!referrerId) return { ok: false, awarded: 0, reason: "Unknown invite code." };
    if (referrerId === newUserId) return { ok: false, awarded: 0, reason: "Self-referral." };

    const count = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM scraypr_referrals WHERE referrer_id = ${referrerId}
    `);
    if (Number(count.rows[0]?.n ?? 0) >= REFERRAL_CAP) {
      return { ok: false, awarded: 0, reason: "Referral limit reached." };
    }

    try {
      await db.execute(sql`
        INSERT INTO scraypr_referrals (referrer_id, referred_id, code, points)
        VALUES (${referrerId}, ${newUserId}, ${code}, ${REFERRAL_POINTS})
      `);
    } catch {
      // This friend has already been credited to somebody (double submit).
      return { ok: false, awarded: 0, reason: "This friend has already been counted." };
    }

    await creditLedger(
      referrerId,
      "referral_bonus",
      REFERRAL_POINTS,
      `Friend joined — ${coinLabel(REFERRAL_POINTS)}`
    );
    return { ok: true, awarded: REFERRAL_POINTS };
  } catch (e) {
    console.error("[referrals] could not pay:", e instanceof Error ? e.message : e);
    return { ok: false, awarded: 0, reason: "Could not pay the referral." };
  }
}
