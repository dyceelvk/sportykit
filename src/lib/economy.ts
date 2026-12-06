/**
 * The economy's numbers, with no database and no server code in them.
 *
 * Client components need these figures to draw a balance, a task list or a
 * cash-out floor, and a component that imports `points.ts` would drag the whole
 * database layer into the browser bundle. So the numbers live here, the server
 * modules import them, and no screen hardcodes a rate of its own.
 *
 *   100 points = 1 coin      100 coins = ₦1      10,000 points = ₦1
 */

export const POINTS_PER_COIN = 100;
export const COINS_PER_NAIRA = 100;
export const POINTS_PER_NAIRA = POINTS_PER_COIN * COINS_PER_NAIRA; // 10,000

/** Every completed task pays this, once. */
export const TASK_POINTS = 10;
/** Coming back pays ₦10 a day — 1,000 coins, 100,000 points. */
export const DAILY_COINS = 1_000;
export const RETURN_POINTS = DAILY_COINS * POINTS_PER_COIN;
/** Signing up pays 100 coins (10,000 points = ₦1), once. */
export const WELCOME_COINS = 100;
export const WELCOME_POINTS = WELCOME_COINS * POINTS_PER_COIN;
/** A friend who joins on your link pays 2,000 coins (₦20), once per friend. */
export const REFERRAL_COINS = 2_000;
export const REFERRAL_POINTS = REFERRAL_COINS * POINTS_PER_COIN;
/** Guard rail so a link cannot be farmed. */
export const REFERRAL_CAP = 100;

/**
 * THE CASH-OUT FLOOR: ₦2,000 — 200,000 coins, 20,000,000 points.
 *
 * Below it the button is not offered at all; the Account screen counts down the
 * coins still owed instead. At ₦10 a day from returning and ₦20 a referral, the
 * honest arithmetic is on the rewards screen, not buried here.
 */
export const PAYOUT_FLOOR_NAIRA = 2_000;
export const PAYOUT_FLOOR_COINS = PAYOUT_FLOOR_NAIRA * COINS_PER_NAIRA; // 200,000
export const PAYOUT_THRESHOLD_POINTS = PAYOUT_FLOOR_COINS * POINTS_PER_COIN; // 20,000,000

export const pointsToCoins = (points: number) => Math.floor(Math.max(0, points) / POINTS_PER_COIN);
export const coinsToNaira = (coins: number) => Math.max(0, coins) / COINS_PER_NAIRA;
export const pointsToNaira = (points: number) => pointsToCoins(points) / COINS_PER_NAIRA;
export const coinLabel = (points: number) =>
  `${pointsToCoins(points).toLocaleString("en-NG")} coin${pointsToCoins(points) === 1 ? "" : "s"}`;
