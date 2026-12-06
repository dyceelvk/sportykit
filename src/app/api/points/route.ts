import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import {
  earnPoints,
  pointsFor,
  PointAction,
  POINT_RULES,
  REFERRAL_COINS,
  RETURN_POINTS,
  WELCOME_COINS,
  WELCOME_POINTS,
} from "@/lib/points";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/points
 *   GET                          → balance, rank, today's earn table, history
 *   POST { action: PointAction } → award that action (server decides the amount)
 *
 * The client never sends a number. `action` is validated against the earn table,
 * which also carries the daily cap that stops any of this being farmable.
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { status: "error", message: "Sign in first." },
      { status: 401 }
    );
  }
  try {
    const summary = await pointsFor(session.userId);
    return NextResponse.json({
      status: "ok",
      ...summary,
      rules: POINT_RULES,
      welcomePoints: WELCOME_POINTS,
      welcomeCoins: WELCOME_COINS,
      returnPoints: RETURN_POINTS,
      referralCoins: REFERRAL_COINS,
    });
  } catch (error) {
    return NextResponse.json({
      status: "error",
      message: error instanceof Error ? error.message : "Could not load your points.",
    });
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { status: "error", message: "Sign in first." },
      { status: 401 }
    );
  }
  let body: { action?: string };
  try {
    body = (await req.json()) as { action?: string };
  } catch {
    return NextResponse.json({ status: "error", message: "Invalid request." }, { status: 400 });
  }
  const action = body.action as PointAction | undefined;
  if (!action || !(action in POINT_RULES)) {
    return NextResponse.json({ status: "error", message: "Unknown action." }, { status: 400 });
  }
  try {
    const result = await earnPoints(session.userId, action);
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    return NextResponse.json({
      status: "error",
      message: error instanceof Error ? error.message : "Could not add points.",
    });
  }
}
