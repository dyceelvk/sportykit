/**
 * The popup calendar, with no database and no browser in it.
 *
 * Kept separate from `popups.ts` so the schedule can be read, reasoned about and
 * tested on its own — `npx tsx scripts/test-popups.ts` runs every rule in the
 * brief against this file.
 */

export type SurveyVariant = "signup" | "usage" | "last_bet" | "no_bet";

export interface PopupState {
  isContributor: boolean;
  signupAt: string | null;
  lastSessionAt: string | null;
  contribAskedOn: string | null;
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
const SURVEY_GAP_HOURS = 6;
const CONSENT_SNOOZE_DAYS = 3;

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const ms = (v: string | null | undefined) => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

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
  const answeredAt = ms(state.surveyAnsweredAt);
  if (answeredAt && now.getTime() - answeredAt < CONSENT_SNOOZE_DAYS * DAY_MS) {
    return null; // they answered: silence for three days
  }

  const lastAt = ms(state.surveyLastAt);
  const newDaySinceLast = lastAt === null || dayKey(new Date(lastAt)) !== today;
  const hasBetCode = state.hasBetCode;

  const nextDayDecision = (): PopupDecision => ({
    kind: "survey",
    variant: hasBetCode ? "last_bet" : "no_bet",
    afterSeconds: SURVEY_AFTER_SECONDS,
    ...(hasBetCode
      ? {
          title: "How did your last bet go?",
          body: "Tell us how the slip you built actually played out — that is how the picks get better.",
        }
      : {
          title: "We noticed you haven't built a code yet",
          body: "You have not generated a booking code or made your own prediction. We would like to know why — and how Sportykit feels so far.",
        }),
  });

  if (state.surveyCount === 0) {
    return {
      kind: "survey",
      variant: "signup",
      afterSeconds: SURVEY_AFTER_SECONDS,
      title: "Hello — how is Sportykit treating you?",
      body: "One tap tells us more than a hundred guesses. Tell us anything else in the box.",
    };
  }

  if (state.surveyCount === 1) {
    if (state.usageSeconds >= SURVEY_USAGE_SECONDS) {
      return {
        kind: "survey",
        variant: "usage",
        afterSeconds: SURVEY_AFTER_SECONDS,
        title: "Half an hour in — how is it going?",
        body: "You have used Sportykit for a while now, so your answer carries weight.",
      };
    }
    return null;
  }

  if (state.surveyCount === 2) {
    const sixHoursOn = lastAt !== null && now.getTime() - lastAt >= SURVEY_GAP_HOURS * 60 * 60 * 1000;
    if (sixHoursOn && newDaySinceLast) return nextDayDecision();
    if (sixHoursOn) {
      return {
        kind: "survey",
        variant: "usage",
        afterSeconds: SURVEY_AFTER_SECONDS,
        title: "Six hours later — anything changed?",
        body: "Last time we asked, you had been in the app a while. Is it still holding up?",
      };
    }
    return null;
  }

  // Three asks done. From here it only appears on a day they come back.
  if (newDaySinceLast) return nextDayDecision();
  return null;
}

