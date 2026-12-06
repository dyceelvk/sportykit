/**
 * The points ledger and the popup calendar against a real Postgres.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/test-points-db.ts
 *
 * Everything here goes through the same functions the API routes call, so it is
 * the database behaviour being checked — the unique index, the daily guard, the
 * one-time tasks, and the epoch reset.
 */
import {
  creditLedger,
  REFERRAL_COINS,
  REFERRAL_POINTS,
  WELCOME_COINS,
  WELCOME_POINTS,
  grantWelcomeBonus,
  pointsFor,
  earnPoints,
  POINT_RULES,
  RETURN_POINTS,
  pointsToCoins,
  pointsToNaira,
} from "../src/lib/points";
import { inviteFor, payReferral } from "../src/lib/referrals";
import {
  PAYOUT_FLOOR_COINS,
  PAYOUT_FLOOR_NAIRA,
  PAYOUT_THRESHOLD_POINTS,
  pointsToNaira as floorNaira,
  readAccount,
  requestPayout,
  savePayoutAccount,
} from "../src/lib/rewards";
import { nextPopupFor, recordPopupEvent } from "../src/lib/popups";
import { db } from "../src/db";
import { sql } from "drizzle-orm";

const USER = 990001;
/** A second account with no history, for the "too poor to cash out" checks. */
const PUNTER = 990002;
let pass = 0;
const fails: string[] = [];
function check(name: string, got: unknown, want: unknown) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++;
  else fails.push(`${name}\n   got  ${a}\n   want ${b}`);
}

async function clean() {
  const attempt = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch {
      /* the table does not exist yet on a fresh database */
    }
  };
  await attempt(() => db.execute(sql`DELETE FROM scraypr_point_ledger WHERE user_id = ${USER}`));
  await attempt(() => db.execute(sql`DELETE FROM scraypr_point_totals WHERE user_id = ${USER}`));
  await attempt(() => db.execute(sql`DELETE FROM scraypr_popup_state WHERE user_id = ${USER}`));
  await attempt(() => db.execute(sql`DELETE FROM scraypr_referrals WHERE referrer_id = ${USER} OR referred_id IN (${USER}, ${USER + 1})`));
  await attempt(() => db.execute(sql`DELETE FROM scraypr_invites WHERE user_id = ${USER}`));
  await attempt(() => db.execute(sql`DELETE FROM scraypr_payout_requests WHERE user_id = ${USER}`));
  await attempt(() => db.execute(sql`DELETE FROM scraypr_reward_events WHERE user_id = ${USER}`));
  await attempt(() => db.execute(sql`DELETE FROM scraypr_reward_accounts WHERE user_id = ${USER}`));
  await attempt(() => db.execute(sql`DELETE FROM scraypr_payout_accounts WHERE user_id = ${USER}`));
  for (const id of [USER, PUNTER, USER + 1]) {
    await attempt(() => db.execute(sql`DELETE FROM scraypr_point_ledger WHERE user_id = ${id}`));
    await attempt(() => db.execute(sql`DELETE FROM scraypr_point_totals WHERE user_id = ${id}`));
    await attempt(() => db.execute(sql`DELETE FROM scraypr_reward_accounts WHERE user_id = ${id}`));
    await attempt(() => db.execute(sql`DELETE FROM scraypr_payout_accounts WHERE user_id = ${id}`));
    await attempt(() => db.execute(sql`DELETE FROM scraypr_payout_requests WHERE user_id = ${id}`));
  }
}

(async () => {
  await clean();

  // ---------------------------------------------------------------- the rates
  check("rates · 100 points = 1 coin", pointsToCoins(100), 1);
  check("rates · 245 points = 2 coins", pointsToCoins(245), 2);
  check("rates · 10,000 points = ₦1", pointsToNaira(10_000), 1);
  check("daily · returning is ₦10", pointsToNaira(RETURN_POINTS), 10);
  check("rates · 2,450 points = ₦0.24", Number(pointsToNaira(2450).toFixed(2)), 0.24);
  check("rules · eight one-time tasks", Object.values(POINT_RULES).filter((r) => r.once).length, 8);
  check("rules · exactly one repeating award", Object.values(POINT_RULES).filter((r) => !r.once).length, 1);
  check("rules · a pick is not in the table", "pick_made" in POINT_RULES, false);
  check("rules · analysis is not in the table", "ai_analysis" in POINT_RULES, false);

  // ------------------------------------------------------------- a new player
  const fresh = await pointsFor(USER);
  check("new account · starts at zero (before the welcome bonus)", fresh.points, 0);
  check("new account · no coins yet", fresh.coins, 0);

  // ------------------------------------------------------- the sign-up bonus
  check("welcome · 100 coins is what the screen promises", WELCOME_COINS, 100);
  check("welcome · paid once", (await grantWelcomeBonus(USER)), WELCOME_POINTS);
  check("welcome · a retry pays nothing", (await grantWelcomeBonus(USER)), 0);
  const welcomed = await pointsFor(USER);
  check("welcome · the balance shows 100 coins", welcomed.coins, 100);
  check("welcome · 10 000 points is ₦1", welcomed.naira, 1);
  check("new account · nothing done", fresh.tasksDone, 0);

  // -------------------------------------------------------------- the return
  const first = await earnPoints(USER, "daily_return");
  check("return · pays ₦10 a day — 1,000 coins", first.awarded, 100_000);
  const second = await earnPoints(USER, "daily_return");
  check("return · refuses a second time today", second.awarded, 0);
  check("return · and says why", /today/i.test(second.reason ?? ""), true);

  // ----------------------------------------------------------- a once-only task
  const bet = await earnPoints(USER, "bet_settled");
  check("task · a finished bet pays 10", bet.awarded, 10);
  const betAgain = await earnPoints(USER, "bet_settled");
  check("task · never pays twice", betAgain.awarded, 0);
  check("task · says it pays once", /once/i.test(betAgain.reason ?? ""), true);

  // ------------------------------------------------- two requests, one payment
  const [a, b] = await Promise.all([
    earnPoints(USER, "chat_completed"),
    earnPoints(USER, "chat_completed"),
  ]);
  check("race · exactly one of two concurrent awards pays", [a.awarded, b.awarded].sort(), [0, 10]);

  // ------------------------------------------------------------- the balance
  const after = await pointsFor(USER);
  check("balance · 10 000 welcome + 100 000 daily + two tasks", after.points, 110_020);
  check("balance · 1,100 coins", after.coins, 1_100);
  check("balance · two one-time tasks done (the return is not a task)", after.tasksDone, 2);
  check("balance · returned today", after.returnedToday, true);

  // ------------------------------------------------------- the popup calendar
  const p0 = await nextPopupFor(USER, 10);
  check("popup · contribution first, ten seconds in", p0.decision?.kind, "contribution");
  check("popup · not before ten seconds", (await nextPopupFor(USER, 5)).decision, null);
  await recordPopupEvent(USER, "shown", { kind: "contribution" });

  const pNoSurvey = await nextPopupFor(USER, 60);
  check("popup · nothing on the way in any more", pNoSurvey.decision, null);

  await recordPopupEvent(USER, "heartbeat", { seconds: 1800 });
  const p1 = await nextPopupFor(USER, 60);
  check("popup · thirty minutes of use brings the first ask", p1.decision?.variant, "usage");
  await recordPopupEvent(USER, "shown", { kind: "survey" });
  await recordPopupEvent(USER, "answered", { kind: "survey" });

  const pSameVisit = await nextPopupFor(USER, 1200);
  check("popup · the same visit gets no second ask", pSameVisit.decision, null);

  // The next visit: a session that began after the answer.
  await db.execute(sql`
    UPDATE scraypr_popup_state
    SET session_started_at = NOW() + INTERVAL '1 hour',
        last_session_at = NOW() + INTERVAL '1 hour'
    WHERE user_id = ${USER}
  `);
  const p2 = await nextPopupFor(USER, 10);
  check("popup · the next visit asks how the last bet went", p2.decision?.variant, "no_bet");
  await recordPopupEvent(USER, "shown", { kind: "survey" });
  await recordPopupEvent(USER, "answered", { kind: "survey" });

  // Three days later.
  await db.execute(sql`
    UPDATE scraypr_popup_state
    SET survey_answered_at = NOW() - INTERVAL '4 days',
        session_started_at = NOW() - INTERVAL '1 minute'
    WHERE user_id = ${USER}
  `);
  const p3 = await nextPopupFor(USER, 10);
  check("popup · three days later it is 'how is Sportykit treating you'", p3.decision?.variant, "treating");
  await recordPopupEvent(USER, "shown", { kind: "survey" });
  await recordPopupEvent(USER, "answered", { kind: "survey" });

  // Six days after that answer.
  await db.execute(sql`
    UPDATE scraypr_popup_state
    SET survey_answered_at = NOW() - INTERVAL '7 days',
        session_started_at = NOW() - INTERVAL '1 minute'
    WHERE user_id = ${USER}
  `);
  const p4 = await nextPopupFor(USER, 10);
  check("popup · six days later it is the last bet again", p4.decision?.variant, "no_bet");

  // ------------------------------------------------------------- referrals
  const friend = USER + 1;
  check("referral · an invite code is created", (await inviteFor(USER)).code.length > 0, true);
  const mineAgain = await inviteFor(USER);
  check("referral · the code never changes", mineAgain.code, (await inviteFor(USER)).code);
  const paid = await payReferral(mineAgain.code, friend);
  check("referral · a joined friend pays the inviter", paid.awarded, REFERRAL_POINTS);
  check("referral · 2,000 coins", REFERRAL_COINS, 2000);
  check("referral · one friend is ₦20 of the ₦2,000 floor", floorNaira(REFERRAL_POINTS), 20);
  const paidAgain = await payReferral(mineAgain.code, friend);
  check("referral · the same friend cannot pay twice", paidAgain.awarded, 0);
  const selfRef = await payReferral(mineAgain.code, USER);
  check("referral · you cannot refer yourself", selfRef.awarded, 0);

  // -------------------------------------------------------- the cash-out floor
  check("cash-out · the floor is ₦2,000", PAYOUT_FLOOR_NAIRA, 2000);
  check("cash-out · 200,000 coins of it", PAYOUT_FLOOR_COINS, 200_000);
  check("cash-out · which is 20,000,000 points", PAYOUT_THRESHOLD_POINTS, 20_000_000);
  check("cash-out · and 20,000,000 points really is ₦2,000", floorNaira(20_000_000), 2000);
  check("cash-out · 10,000 points is ₦1, not ₦10,000", floorNaira(10_000), 1);

  {
    const below = await readAccount(PUNTER);
    check("cash-out · an ordinary balance cannot cash out", below.canRequestPayout, false);
    check("cash-out · and it is told how far away the floor is", below.payoutFloor.naira, 2000);
    await savePayoutAccount(PUNTER, {
      bankName: "Test Bank",
      accountNumber: "0123456789",
      accountName: "Test Account",
    });
    let refused = "";
    try {
      await requestPayout(PUNTER);
    } catch (e) {
      refused = e instanceof Error ? e.message : String(e);
    }
    check(
      "cash-out · asking below the floor is refused, in coins",
      /200,000 coins/.test(refused) && /₦2,000/.test(refused),
      true
    );
    console.log(`   (refusal reads: ${refused})`);
  }

  {
    // Put the account exactly on the floor and check the door opens.
    const owed = PAYOUT_THRESHOLD_POINTS - (await pointsFor(USER)).points;
    if (owed > 0) await creditLedger(USER, "test_topup", owed, "test top-up to the floor");
    const at = await readAccount(USER);
    check("cash-out · at the floor the button unlocks", at.canRequestPayout, true);
    check(
      "cash-out · a balance sitting above the floor is worth at least ₦2,000",
      Math.round(floorNaira(at.points)) >= 2000,
      true
    );
    check("cash-out · nothing left to reach", at.payoutFloor.coinsRemaining, 0);
  }

  // ------------------------------------------------------------ the archive
  const arch = await db.execute<{ n: number }>(sql`SELECT COUNT(*)::int AS n FROM scraypr_point_ledger_v1_archive`);
  const epoch = await db.execute<{ n: number }>(sql`SELECT COUNT(*)::int AS n FROM scraypr_economy_epoch WHERE id = 2`);
  check("epoch · the re-base is recorded once", Number(epoch.rows[0]?.n ?? 0), 1);
  console.log(`   (archive table has ${Number(arch.rows[0]?.n ?? 0)} archived rows)`);

  await clean();
  await db.$client.end();
  console.log(`points + popups on Postgres: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.log("  ✗ " + f);
  process.exit(fails.length ? 1 : 0);
})();
