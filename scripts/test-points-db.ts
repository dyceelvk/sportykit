/**
 * The points ledger and the popup calendar against a real Postgres.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/test-points-db.ts
 *
 * Everything here goes through the same functions the API routes call, so it is
 * the database behaviour being checked — the unique index, the daily guard, the
 * one-time tasks, and the epoch reset.
 */
import { pointsFor, earnPoints, POINT_RULES, pointsToCoins, pointsToNaira } from "../src/lib/points";
import { nextPopupFor, recordPopupEvent } from "../src/lib/popups";
import { db } from "../src/db";
import { sql } from "drizzle-orm";

const USER = 990001;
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
}

(async () => {
  await clean();

  // ---------------------------------------------------------------- the rates
  check("rates · 100 points = 1 coin", pointsToCoins(100), 1);
  check("rates · 245 points = 2 coins", pointsToCoins(245), 2);
  check("rates · 10,000 points = ₦1", pointsToNaira(10_000), 1);
  check("rates · 2,450 points = ₦0.24", Number(pointsToNaira(2450).toFixed(2)), 0.24);
  check("rules · eight one-time tasks", Object.values(POINT_RULES).filter((r) => r.once).length, 8);
  check("rules · exactly one repeating award", Object.values(POINT_RULES).filter((r) => !r.once).length, 1);
  check("rules · a pick is not in the table", "pick_made" in POINT_RULES, false);
  check("rules · analysis is not in the table", "ai_analysis" in POINT_RULES, false);

  // ------------------------------------------------------------- a new player
  const fresh = await pointsFor(USER);
  check("new account · starts at zero", fresh.points, 0);
  check("new account · no coins yet", fresh.coins, 0);
  check("new account · nothing done", fresh.tasksDone, 0);

  // -------------------------------------------------------------- the return
  const first = await earnPoints(USER, "daily_return");
  check("return · pays 50", first.awarded, 50);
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
  check("balance · 50 + 10 + 10", after.points, 70);
  check("balance · 70 points is still 0 coins", after.coins, 0);
  check("balance · two one-time tasks done (the return is not a task)", after.tasksDone, 2);
  check("balance · returned today", after.returnedToday, true);
  check("balance · a coin is still 30 points away", 100 - after.points, 30);

  // ------------------------------------------------------- the popup calendar
  const p0 = await nextPopupFor(USER, 10);
  check("popup · contribution first, ten seconds in", p0.decision?.kind, "contribution");
  check("popup · not before ten seconds", (await nextPopupFor(USER, 5)).decision, null);
  await recordPopupEvent(USER, "shown", { kind: "contribution" });
  const p1 = await nextPopupFor(USER, 12);
  check("popup · then the first survey", p1.decision?.variant, "signup");
  await recordPopupEvent(USER, "shown", { kind: "survey" });
  const p2 = await nextPopupFor(USER, 60);
  check("popup · nothing more until thirty minutes of use", p2.decision, null);
  await recordPopupEvent(USER, "heartbeat", { seconds: 1800 });
  const p3 = await nextPopupFor(USER, 60);
  check("popup · thirty minutes of use brings the second ask", p3.decision?.variant, "usage");
  await recordPopupEvent(USER, "answered", { kind: "survey" });
  const p4 = await nextPopupFor(USER, 600);
  check("popup · answering buys three days of quiet", p4.decision, null);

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
