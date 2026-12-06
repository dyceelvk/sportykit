/**
 * The popup calendar, with no database and no browser in it.
 *
 * Kept separate from `popups.ts` so the schedule can be read, reasoned about and
 * tested on its own — `npx tsx scripts/test-popups.ts` runs every rule in the
 * brief against this file.
 *
 * THE CONTRIBUTION CARD   ten seconds after sign-in, once a day until they give.
 * THE "HOW DO YOU FEEL" CARD
 *
 *   1. the first ask is after **thirty minutes of real use** — never on the way
 *      in, because a person two taps into the app has nothing to tell us yet;
 *   2. the second ask is on the next visit, ten seconds in: **"how was your last
 *      prediction and bet?"** (or, if they have never built one, the question
 *      that says exactly that);
 *   3. after that answer, quiet for **three days**; on the first visit after
 *      those three days: **"how is Sportykit treating you?"**;
 *   4. after that answer, quiet for **six days**; on the first visit after:
 *      **"how was your last prediction and bet?"** again;
 *   5. and it keeps turning — three days, then six, then three, then six.
 *
 * "Visit" is literal: a session that started *after* their last answer. Being
 * mid-session never triggers it, and neither does simply waiting.
 */

export type SurveyVariant = "usage" | "last_bet" | "no_bet" | "treating";

export interface PopupState {
  isContributor: boolean;
  signupAt: string | null;
  /** The previous session, before this one. */
  lastSessionAt: string | null;
  /** When the session now on screen began. */
  sessionStartedAt: string | null;
  contribAskedOn: string | null;
  /** How many times the survey card has been put on screen. */
  surveyCount: number;
  surveyLastAt: string | null;
  surveyAnsweredAt: string | null;
  usageSeconds: number;
  hasBetCode: boolean;
}

export interface PopupDecision {
  kind: "contribution" | "survey";
  variant?: SurveyVariant;
  /** How long into the session it can appear. */
  afterSeconds: number;
  title?: string;
  body?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const CONTRIBUTION_AFTER_SECONDS = 10;
const SURVEY_AFTER_SECONDS = 10;
const SURVEY_USAGE_SECONDS = 30 * 60; // thirty minutes of real use
const GAP_AFTER_LAST_BET_DAYS = 3;
const GAP_AFTER_TREATING_DAYS = 6;

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const ms = (v: string | null | undefined) => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

const lastBetCard = (hasBetCode: boolean): PopupDecision => ({
  kind: "survey",
  variant: hasBetCode ? "last_bet" : "no_bet",
  afterSeconds: SURVEY_AFTER_SECONDS,
  ...(hasBetCode
    ? {
        title: "How was your last prediction and bet?",
        body: "Tell us how the slip you built actually played out — that is how the picks get better.",
      }
    : {
        title: "How was your last prediction?",
        body: "We noticed you haven't generated a code or called a match yet. Tell us what has stood in the way — and how Sportykit feels so far.",
      }),
});

const treatingCard = (): PopupDecision => ({
  kind: "survey",
  variant: "treating",
  afterSeconds: SURVEY_AFTER_SECONDS,
  title: "How is Sportykit treating you?",
  body: "Not the last slip — the app itself. Anything you would change?",
});

/**
 * The whole schedule, as a pure function, so it can be reasoned about (and
 * tested) without a database or a browser.
 */
export function decidePopup(
  state: PopupState,
  now: Date,
  secondsInSession: number
): PopupDecision | null {
  const today = dayKey(now);

  /* ---------------------------------------------------------- contribution */
  if (!state.isContributor) {
    const askedToday = state.contribAskedOn === today;
    if (!askedToday) {
      return { kind: "contribution", afterSeconds: CONTRIBUTION_AFTER_SECONDS };
    }
  }

  /* ---------------------------------------------------------------- survey */
  const count = state.surveyCount;
  const answeredAt = ms(state.surveyAnsweredAt);
  const sessionStart = ms(state.sessionStartedAt);

  /**
   * An ask that follows an answer only happens on a visit that began after that
   * answer. Sitting in the app when the window opens is not a visit.
   */
  const isReturnSinceAnswer =
    answeredAt === null || (sessionStart !== null && sessionStart > answeredAt);

  // 1. Nothing asked yet: the first ask is thirty minutes in.
  if (count === 0) {
    if (state.usageSeconds >= SURVEY_USAGE_SECONDS) {
      return {
        kind: "survey",
        variant: "usage",
        afterSeconds: SURVEY_AFTER_SECONDS,
        title: "Half an hour in — how is Sportykit treating you?",
        body: "You have used the app properly now, so your answer carries weight. One tap is enough.",
      };
    }
    return null;
  }

  // 2. The second ask: on the next visit, ten seconds in.
  if (count === 1) {
    if (answeredAt === null) return null; // they have not answered the first
    if (!isReturnSinceAnswer) return null;
    return lastBetCard(state.hasBetCode);
  }

  // 3. From here the calendar turns: "how was your last bet" (even counts) and
  //    "how is Sportykit treating you" (odd counts), three days then six.
  if (answeredAt === null) return null; // dismissing without answering keeps it waiting
  if (!isReturnSinceAnswer) return null;

  // Cards 1 and 2 are the "usage" and "last bet" asks above, so an even count
  // (2, 4, 6 …) is followed by the three-day wait and the "treating you" card,
  // and an odd count (3, 5 …) by the six-day wait and "last bet" again.
  const even = count % 2 === 0;
  const gapDays = even ? GAP_AFTER_LAST_BET_DAYS : GAP_AFTER_TREATING_DAYS;
  if (now.getTime() - answeredAt < gapDays * DAY_MS) return null;

  return even ? treatingCard() : lastBetCard(state.hasBetCode);
}
