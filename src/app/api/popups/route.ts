import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { nextPopupFor, recordPopupEvent, type PopupEvent } from "@/lib/popups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/popups
 *
 *   GET  ?seconds=<seconds in this session>
 *        → { status, popup: decision | null, state }
 *
 *   POST { event: "session_start" | "heartbeat" | "shown" | "dismissed" | "answered",
 *          kind?: "contribution" | "survey", seconds?: number }
 *        → { status, state, popup }
 *
 * The schedule itself lives in `lib/popups.ts` on the server, so a cleared
 * browser cache cannot reset it and two devices cannot both be "first asks".
 */

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ status: "guest", popup: null }, { status: 200 });

  const seconds = Math.max(0, Math.min(6 * 60 * 60, Number(req.nextUrl.searchParams.get("seconds")) || 0));
  try {
    const { decision, state } = await nextPopupFor(session.userId, seconds);
    return NextResponse.json({ status: "ok", popup: decision, state });
  } catch (error) {
    return NextResponse.json({
      status: "error",
      popup: null,
      message: error instanceof Error ? error.message : "Could not check the popup schedule.",
    });
  }
}

const EVENTS: PopupEvent[] = ["session_start", "heartbeat", "shown", "dismissed", "answered"];

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ status: "guest" }, { status: 200 });

  let body: { event?: string; kind?: string; seconds?: number };
  try {
    body = (await req.json()) as { event?: string; kind?: string; seconds?: number };
  } catch {
    return NextResponse.json({ status: "error", message: "Invalid request." }, { status: 400 });
  }
  const event = body.event as PopupEvent | undefined;
  if (!event || !EVENTS.includes(event)) {
    return NextResponse.json({ status: "error", message: "Unknown event." }, { status: 400 });
  }
  const kind = body.kind === "contribution" || body.kind === "survey" ? body.kind : undefined;

  try {
    const state = await recordPopupEvent(session.userId, event, { kind, seconds: body.seconds });
    const { decision } = await nextPopupFor(session.userId, Number(body.seconds) || 0);
    return NextResponse.json({ status: "ok", state, popup: event === "shown" || event === "answered" ? null : decision });
  } catch (error) {
    return NextResponse.json({
      status: "error",
      message: error instanceof Error ? error.message : "Could not record that.",
    });
  }
}
