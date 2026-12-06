import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { inviteFor } from "@/lib/referrals";
import { REFERRAL_COINS, REFERRAL_POINTS, WELCOME_COINS } from "@/lib/points";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/invite  →  this account's link, and what it has earned so far.
 *
 * The code is stable for the life of the account, so a link already in someone's
 * WhatsApp keeps working after a rename.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ status: "error", message: "Sign in first." }, { status: 401 });
  }
  try {
    const invite = await inviteFor(session.userId);
    const origin = req.nextUrl.origin || "https://sportykit.vercel.app";
    return NextResponse.json({
      status: "ok",
      ...invite,
      url: `${origin}${invite.path}`,
      message: `Invite a friend and earn ${REFERRAL_COINS.toLocaleString("en-NG")} coins when they join.`,
      friendCoins: WELCOME_COINS,
      pointsPerFriend: REFERRAL_POINTS,
    });
  } catch (error) {
    return NextResponse.json({
      status: "error",
      message: error instanceof Error ? error.message : "Could not build your invite link.",
    });
  }
}
