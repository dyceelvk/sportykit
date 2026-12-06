/**
 * The popup schedule, exercised as a pure function.
 *
 *   npx tsx scripts/test-popups.ts
 *
 * Every case below is a sentence from the brief, turned into an assertion.
 */
import { decidePopup, type PopupState } from "../src/lib/popup-schedule";

let pass = 0;
const fails: string[] = [];

const NOW = new Date("2026-12-05T12:00:00.000Z");
const iso = (d: Date) => d.toISOString();
const base: PopupState = {
  isContributor: false,
  signupAt: iso(new Date("2026-12-05T11:00:00.000Z")),
  lastSessionAt: iso(NOW),
  contribAskedOn: null,
  surveyCount: 0,
  surveyLastAt: null,
  surveyAnsweredAt: null,
  usageSeconds: 0,
  hasBetCode: false,
};
const s = (over: Partial<PopupState>): PopupState => ({ ...base, ...over });

function check(name: string, got: unknown, want: unknown) {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) pass++;
  else fails.push(`${name}\n   got  ${a}\n   want ${b}`);
}

// 1 · a non-contributor is asked for a contribution ten seconds in
check(
  "contribution · first ask of the day",
  decidePopup(s({}), NOW, 10)?.kind,
  "contribution"
);
check(
  "contribution · ten seconds, not one",
  decidePopup(s({ contribAskedOn: null }), NOW, 5)?.afterSeconds,
  10
);
// 2 · once a day, not twice
check(
  "contribution · already asked today",
  decidePopup(s({ contribAskedOn: "2026-12-05" }), NOW, 600)?.kind,
  "survey"
);
// 3 · a returning non-contributor inside 24h still gets the ask, on the same mark
check(
  "contribution · returning within 24h",
  decidePopup(s({ lastSessionAt: iso(new Date("2026-12-04T20:00:00.000Z")), contribAskedOn: null }), NOW, 10)?.kind,
  "contribution"
);
// 4 · a contributor is never asked for money
check(
  "contribution · contributor is not asked",
  decidePopup(s({ isContributor: true, surveyCount: 3, surveyLastAt: iso(new Date("2026-12-01T00:00:00.000Z")) }), NOW, 10)?.kind,
  "survey"
);
check(
  "contribution · contributor who just answered gets nothing",
  decidePopup(s({ isContributor: true, surveyCount: 3, surveyLastAt: iso(new Date("2026-12-04T12:00:00.000Z")), surveyAnsweredAt: iso(new Date("2026-12-04T12:00:00.000Z")) }), NOW, 10),
  null
);
// 5 · the three escalating asks
check(
  "survey · right after signup",
  decidePopup(s({ isContributor: true }), NOW, 10)?.variant,
  "signup"
);
check(
  "survey · not at thirty minutes of use yet",
  decidePopup(s({ isContributor: true, surveyCount: 1, surveyLastAt: iso(new Date("2026-12-05T11:00:00.000Z")), usageSeconds: 1200 }), NOW, 60),
  null
);
check(
  "survey · after thirty minutes of use",
  decidePopup(s({ isContributor: true, surveyCount: 1, surveyLastAt: iso(new Date("2026-12-05T11:00:00.000Z")), usageSeconds: 1800 }), NOW, 60)?.variant,
  "usage"
);
check(
  "survey · six hours after the last, same day",
  decidePopup(s({ isContributor: true, surveyCount: 2, surveyLastAt: iso(new Date("2026-12-05T05:00:00.000Z")), usageSeconds: 3600 }), NOW, 60)?.variant,
  "usage"
);
check(
  "survey · too soon after the second ask",
  decidePopup(s({ isContributor: true, surveyCount: 2, surveyLastAt: iso(new Date("2026-12-05T10:00:00.000Z")) }), NOW, 60),
  null
);
// 6 · next day, the question changes
check(
  "survey · next day, with a code in their history",
  decidePopup(s({ isContributor: true, surveyCount: 3, surveyLastAt: iso(new Date("2026-12-04T09:00:00.000Z")), hasBetCode: true }), NOW, 30)?.variant,
  "last_bet"
);
check(
  "survey · next day, never generated a code",
  decidePopup(s({ isContributor: true, surveyCount: 3, surveyLastAt: iso(new Date("2026-12-04T09:00:00.000Z")), hasBetCode: false }), NOW, 30)?.variant,
  "no_bet"
);
// 7 · consent buys three days of quiet
check(
  "survey · consent silences it for three days",
  decidePopup(s({ isContributor: true, surveyCount: 3, surveyAnsweredAt: iso(new Date("2026-12-03T12:00:00.000Z")) }), NOW, 600),
  null
);
check(
  "survey · and comes back after three days",
  decidePopup(s({ isContributor: true, surveyCount: 3, surveyAnsweredAt: iso(new Date("2026-12-01T12:00:00.000Z")), surveyLastAt: iso(new Date("2026-12-01T12:00:00.000Z")) }), NOW, 30)?.kind,
  "survey"
);
// 8 · a contributor who has never been asked still gets the first ask
check(
  "survey · contributor, first ever ask",
  decidePopup(s({ isContributor: true, contribAskedOn: "2026-12-05" }), NOW, 10)?.variant,
  "signup"
);

console.log(`popup schedule: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log("  ✗ " + f);
process.exit(fails.length ? 1 : 0);
