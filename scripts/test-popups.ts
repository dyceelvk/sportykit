/**
 * The popup calendar, pinned in tests.
 *
 * Every sentence in the brief is an assertion here. If a rule changes, this file
 * changes with it — that is the point: nobody should be able to move the schedule
 * without saying so out loud.
 *
 *   npm run test:popups
 */

import { decidePopup, type PopupState } from "../src/lib/popup-schedule";

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}`, detail === undefined ? "" : JSON.stringify(detail));
  }
}

const base = (over: Partial<PopupState> = {}): PopupState => ({
  isContributor: false,
  signupAt: "2026-12-01T09:00:00.000Z",
  lastSessionAt: null,
  sessionStartedAt: "2026-12-01T09:00:00.000Z",
  contribAskedOn: null,
  surveyCount: 0,
  surveyLastAt: null,
  surveyAnsweredAt: null,
  usageSeconds: 0,
  hasBetCode: false,
  ...over,
});

/**
 * The survey tests start from a contributor, because the contribution card has
 * priority by design — a person who has not contributed is the one that card
 * exists for, and it would otherwise answer every question in this file.
 */
const sb = (over: Partial<PopupState> = {}): PopupState => base({ isContributor: true, ...over });

const at = (iso: string) => new Date(iso);
const MIN = 60;

console.log("\nContribution card");
{
  const d = decidePopup(base(), at("2026-12-01T09:00:10Z"), 10);
  check("first sign-in: asks at ten seconds", d?.kind === "contribution" && d.afterSeconds === 10, d);
}
{
  const d = decidePopup(base({ contribAskedOn: "2026-12-01" }), at("2026-12-01T09:05:00Z"), 300);
  check("asked today: does not ask again today", d === null, d);
}
{
  const d = decidePopup(base({ contribAskedOn: "2026-12-01" }), at("2026-12-02T08:00:10Z"), 10);
  check("next day, still not a contributor: asks again", d?.kind === "contribution", d);
}
{
  const d = decidePopup(base({ isContributor: true }), at("2026-12-01T09:00:10Z"), 10);
  check("already a contributor: never asked", d?.kind !== "contribution", d);
}

console.log("\nThe first feel-ask belongs to thirty minutes of use");
{
  const d = decidePopup(sb(), at("2026-12-01T09:00:10Z"), 10);
  check("ten seconds after sign-up: no feel-ask", d?.kind !== "survey", d);
}
{
  const d = decidePopup(sb({ usageSeconds: 29 * MIN }), at("2026-12-01T09:31:00Z"), 1800);
  check("twenty-nine minutes in: still nothing", d?.kind !== "survey", d);
}
{
  const d = decidePopup(sb({ usageSeconds: 30 * MIN }), at("2026-12-01T09:31:00Z"), 1800);
  check(
    "thirty minutes in: asks how it is treating them",
    d?.kind === "survey" && d.variant === "usage",
    d
  );
}

console.log("\nSecond ask: the next visit, ten seconds in");
{
  const answered = {
    surveyCount: 1,
    surveyAnsweredAt: "2026-12-01T10:00:00Z",
    surveyLastAt: "2026-12-01T10:00:00Z",
    usageSeconds: 40 * MIN,
    hasBetCode: true,
  };
  const sameSession = decidePopup(
    sb({ ...answered, sessionStartedAt: "2026-12-01T09:00:00Z" }),
    at("2026-12-01T10:30:00Z"),
    5400
  );
  check("same session: does not ask", sameSession === null, sameSession);

  const nextVisit = decidePopup(
    sb({ ...answered, sessionStartedAt: "2026-12-01T19:00:00Z" }),
    at("2026-12-01T19:00:10Z"),
    10
  );
  check(
    "next visit with a bet behind them: 'how was your last prediction and bet?'",
    nextVisit?.variant === "last_bet",
    nextVisit
  );

  const neverBuilt = decidePopup(
    sb({ ...answered, hasBetCode: false, sessionStartedAt: "2026-12-01T19:00:00Z" }),
    at("2026-12-01T19:00:10Z"),
    10
  );
  check(
    "next visit with no bet ever: the card says so",
    neverBuilt?.variant === "no_bet",
    neverBuilt
  );
}

console.log("\nThen three days, then six, then three again");
{
  const afterLastBet = {
    surveyCount: 2, // usage, last bet — both answered
    surveyAnsweredAt: "2026-12-01T19:05:00Z",
    surveyLastAt: "2026-12-01T19:00:00Z",
    usageSeconds: 40 * MIN,
    hasBetCode: true,
  };
  const day2 = decidePopup(
    sb({ ...afterLastBet, sessionStartedAt: "2026-12-02T09:00:00Z" }),
    at("2026-12-02T09:00:10Z"),
    10
  );
  check("one day later: silent", day2 === null, day2);

  const day4 = decidePopup(
    sb({ ...afterLastBet, sessionStartedAt: "2026-12-05T09:00:00Z" }),
    at("2026-12-05T09:00:10Z"),
    10
  );
  check(
    "three days later: 'how is Sportykit treating you?'",
    day4?.variant === "treating",
    day4
  );

  const afterTreating = {
    ...afterLastBet,
    surveyCount: 3, // usage, last bet, treating — answered on day five
    surveyAnsweredAt: "2026-12-05T09:05:00Z",
  };
  const day7 = decidePopup(
    sb({ ...afterTreating, sessionStartedAt: "2026-12-07T09:00:00Z" }),
    at("2026-12-07T09:00:10Z"),
    10
  );
  check("three days after that: still silent (the gap is six)", day7 === null, day7);

  const day10 = decidePopup(
    sb({ ...afterTreating, sessionStartedAt: "2026-12-12T09:00:00Z" }),
    at("2026-12-12T09:00:10Z"),
    10
  );
  check(
    "six days after that: 'how was your last prediction and bet?'",
    day10?.variant === "last_bet",
    day10
  );

  const afterSecondBet = {
    ...afterTreating,
    surveyCount: 4,
    surveyAnsweredAt: "2026-12-12T09:05:00Z",
  };
  const day13 = decidePopup(
    sb({ ...afterSecondBet, sessionStartedAt: "2026-12-16T09:00:00Z" }),
    at("2026-12-16T09:00:10Z"),
    10
  );
  check("and then it turns back to three days: treating you", day13?.variant === "treating", day13);
}

console.log("\nEdges");
{
  const d = decidePopup(
    sb({
      surveyCount: 2,
      surveyAnsweredAt: "2026-12-01T19:05:00Z",
      sessionStartedAt: "2026-12-10T09:00:00Z",
      usageSeconds: 90 * MIN,
      contribAskedOn: "2026-12-10",
    }),
    at("2026-12-10T09:00:05Z"),
    5
  );
  // The decision carries its own gate: the caller only shows it once the session
  // has been open that long. That keeps "ten seconds" in one place.
  check("the card carries its ten-second gate", d?.kind === "survey" && d.afterSeconds === 10, d);
}
{
  const d = decidePopup(
    sb({
      surveyCount: 2,
      surveyAnsweredAt: "2026-12-01T19:05:00Z",
      surveyLastAt: "2026-12-01T19:00:00Z",
      sessionStartedAt: "2026-12-10T09:00:00Z",
      hasBetCode: true,
    }),
    at("2026-12-10T09:00:10Z"),
    10
  );
  check("ten seconds into the visit: the card", d?.kind === "survey" && d.afterSeconds === 10, d);
}
{
  const d = decidePopup(
    sb({ surveyCount: 1, surveyAnsweredAt: null, usageSeconds: 90 * MIN }),
    at("2026-12-02T09:00:10Z"),
    10
  );
  check("dismissed without answering: no next ask", d?.kind !== "survey", d);
}

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
