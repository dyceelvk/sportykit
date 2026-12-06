/**
 * When Sportykit is allowed to interrupt someone, and with which card.
 *
 * There are exactly two cards and the whole schedule lives here, on the server,
 * so it is the same on a phone, on the web and after a reinstall — the old rule
 * lived in `localStorage` and reset whenever someone cleared their browser.
 *
 * THE CONTRIBUTION CARD  (only for someone who has not contributed)
 *   · ten seconds after they sign up or sign in,
 *   · then once a day, every day they open the app, until they are marked as a
 *     contributor.
 *
 * THE "HOW DO YOU FEEL" CARD  (see `popup-schedule.ts` for the whole calendar)
 *   1. thirty minutes of real use — not on the way in,
 *   2. the next visit, ten seconds in: "how was your last prediction and bet?",
 *   3. three days of quiet, then "how is Sportykit treating you?",
 *   4. six days of quiet, then "how was your last prediction and bet?" again,
 *   5. and it keeps turning, three then six.
 *
 * Only one card is ever offered at a time: the contribution ask wins, because a
 * person who has not contributed is the one the ask exists for.
 */

import { db } from "@/db";
import { sql } from "drizzle-orm";

export {
  decidePopup,
  type PopupDecision,
  type PopupState,
  type SurveyVariant,
} from "./popup-schedule";
import type { PopupDecision, PopupState } from "./popup-schedule";
import { decidePopup } from "./popup-schedule";

/* ------------------------------- Persistence ------------------------------- */

let ready = false;

export async function ensurePopupSchema() {
  if (ready) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_popup_state (
      user_id INTEGER PRIMARY KEY,
      signup_at TIMESTAMP NULL,
      last_session_at TIMESTAMP NULL,
      session_started_at TIMESTAMP NULL,
      contrib_asked_on DATE NULL,
      survey_count INTEGER NOT NULL DEFAULT 0,
      survey_last_at TIMESTAMP NULL,
      survey_answered_at TIMESTAMP NULL,
      usage_seconds INTEGER NOT NULL DEFAULT 0,
      has_bet_code BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);
  // Older databases were created before the second ask needed to know when a
  // visit began, so the column is added in place rather than assumed.
  await db.execute(sql`
    ALTER TABLE scraypr_popup_state ADD COLUMN IF NOT EXISTS session_started_at TIMESTAMP NULL
  `);
  ready = true;
}

async function readRow(userId: number) {
  await ensurePopupSchema();
  const rows = await db.execute<{
    user_id: number;
    signup_at: string | null;
    last_session_at: string | null;
    session_started_at: string | null;
    contrib_asked_on: string | null;
    survey_count: number;
    survey_last_at: string | null;
    survey_answered_at: string | null;
    usage_seconds: number;
    has_bet_code: boolean;
  }>(sql`SELECT * FROM scraypr_popup_state WHERE user_id = ${userId} LIMIT 1`);
  if (rows.rows[0]) return rows.rows[0];
  await db.execute(sql`
    INSERT INTO scraypr_popup_state (user_id, signup_at)
    VALUES (${userId}, NOW())
    ON CONFLICT (user_id) DO NOTHING
  `);
  const again = await db.execute<{
    user_id: number;
    signup_at: string | null;
    last_session_at: string | null;
    session_started_at: string | null;
    contrib_asked_on: string | null;
    survey_count: number;
    survey_last_at: string | null;
    survey_answered_at: string | null;
    usage_seconds: number;
    has_bet_code: boolean;
  }>(sql`SELECT * FROM scraypr_popup_state WHERE user_id = ${userId} LIMIT 1`);
  return again.rows[0] ?? null;
}

/** Does this player already have a booking code to their name? */
async function hasBetCode(userId: number): Promise<boolean> {
  try {
    const r = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM scraypr_booking_slips WHERE user_id = ${userId}
    `);
    return Number(r.rows[0]?.n ?? 0) > 0;
  } catch {
    return false;
  }
}

async function isContributor(userId: number): Promise<boolean> {
  try {
    const r = await db.execute<{ n: number }>(sql`
      SELECT COUNT(*)::int AS n FROM scraypr_contributions
      WHERE user_id = ${userId} AND status IN ('verified', 'approved', 'paid')
    `);
    return Number(r.rows[0]?.n ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function popupStateFor(userId: number): Promise<PopupState> {
  const row = await readRow(userId);
  return {
    isContributor: await isContributor(userId),
    signupAt: row?.signup_at ?? null,
    lastSessionAt: row?.last_session_at ?? null,
    sessionStartedAt: row?.session_started_at ?? null,
    contribAskedOn: row?.contrib_asked_on ?? null,
    surveyCount: Number(row?.survey_count ?? 0),
    surveyLastAt: row?.survey_last_at ?? null,
    surveyAnsweredAt: row?.survey_answered_at ?? null,
    usageSeconds: Number(row?.usage_seconds ?? 0),
    hasBetCode: row?.has_bet_code ?? (await hasBetCode(userId)),
  };
}

/** The decision for this person, right now. */
export async function nextPopupFor(
  userId: number,
  secondsInSession: number,
  now = new Date()
): Promise<{ decision: PopupDecision | null; state: PopupState }> {
  const state = await popupStateFor(userId);
  const decision = decidePopup(state, now, secondsInSession);
  const ready = decision && secondsInSession >= decision.afterSeconds ? decision : null;
  return { decision: ready, state };
}

export type PopupEvent = "session_start" | "shown" | "dismissed" | "answered" | "heartbeat";

/**
 * Record what happened. Every event is written by the server, so a client that
 * lies about having seen a card does not get a second one.
 */
export async function recordPopupEvent(
  userId: number,
  event: PopupEvent,
  opts: { kind?: "contribution" | "survey"; seconds?: number } = {}
): Promise<PopupState> {
  await ensurePopupSchema();
  await readRow(userId); // makes sure the row exists
  const today = new Date().toISOString().slice(0, 10);
  const seconds = Math.max(0, Math.min(6 * 60 * 60, Math.round(Number(opts.seconds) || 0)));

  if (event === "session_start") {
    await db.execute(sql`
      UPDATE scraypr_popup_state
      SET last_session_at = NOW(),
          session_started_at = NOW(),
          updated_at = NOW()
      WHERE user_id = ${userId}
    `);
  } else if (event === "heartbeat" && seconds > 0) {
    await db.execute(sql`
      UPDATE scraypr_popup_state
      SET usage_seconds = usage_seconds + ${seconds},
          last_session_at = NOW(),
          updated_at = NOW()
      WHERE user_id = ${userId}
    `);
  } else if (event === "shown" && opts.kind === "contribution") {
    await db.execute(sql`
      UPDATE scraypr_popup_state
      SET contrib_asked_on = ${today}::date, updated_at = NOW()
      WHERE user_id = ${userId}
    `);
  } else if (event === "shown" && opts.kind === "survey") {
    await db.execute(sql`
      UPDATE scraypr_popup_state
      SET survey_count = survey_count + 1, survey_last_at = NOW(), updated_at = NOW()
      WHERE user_id = ${userId}
    `);
  } else if (event === "answered" && opts.kind === "survey") {
    // Consent: three days of quiet from this moment. The count was already
    // incremented when the card was shown, so it is not incremented again here.
    await db.execute(sql`
      UPDATE scraypr_popup_state
      SET survey_last_at = NOW(), survey_answered_at = NOW(), updated_at = NOW()
      WHERE user_id = ${userId}
    `);
  } else if (event === "dismissed") {
    // A dismissal still counts as having been asked once — otherwise the card
    // would reappear on the next poll.
    await db.execute(sql`
      UPDATE scraypr_popup_state SET updated_at = NOW() WHERE user_id = ${userId}
    `);
  }

  return popupStateFor(userId);
}
