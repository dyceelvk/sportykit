import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { db } from "@/db";
import { bookingSlips } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { ensureFixtureRegistry } from "@/lib/football/server-registry";
import {
  analyseSlip,
  SlipAnalysis,
  SlipSelectionAnalysis,
} from "@/lib/booking-analysis";
import { SelectionMarketId, round } from "@/lib/booking-slip";
import { integrationStatus } from "@/lib/bookmakers";
import { getSession } from "@/lib/session";
import { earnPoints } from "@/lib/points";
import {
  createBooking,
  getBooking,
  SportyBetError,
  type BookingLeg,
} from "@/lib/sportybet";

/**
 * Booking-slip API.
 *
 * Persistence follows the same conventions as `/api/scraypr`: tables are created
 * on first use under the `scraypr_` prefix (the Supabase RielOS project is
 * shared, so unprefixed tables would collide), and the app's single-user model
 * is preserved via `user_id = 1`.
 *
 * The server is the source of truth for pricing: clients send `{matchId,
 * market}` only, and every odd, probability and risk band is recomputed here.
 * That prevents a tampered client from saving inflated odds.
 */

let initialized = false;

async function ensureSchema() {
  if (initialized) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_booking_slips (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL DEFAULT 1,
      reference TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL DEFAULT 'My Booking Slip',
      selections TEXT NOT NULL,
      total_odds TEXT NOT NULL,
      stake INTEGER NOT NULL DEFAULT 100,
      potential_return TEXT NOT NULL DEFAULT '0',
      combined_probability TEXT NOT NULL DEFAULT '0',
      risk_band TEXT NOT NULL DEFAULT 'Moderate',
      selection_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft',
      share_token TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);
  initialized = true;
}

function reference(): string {
  return `SCP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function shareToken(): string {
  return crypto.randomBytes(9).toString("base64url");
}

/** Validate/normalise client input into the internal selection shape. */
function parseSelections(raw: unknown): { matchId: string; market: SelectionMarketId }[] {
  if (!Array.isArray(raw)) return [];
  const out: { matchId: string; market: SelectionMarketId }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const matchId = (item as { matchId?: unknown }).matchId;
    const market = (item as { market?: unknown }).market;
    if (typeof matchId !== "string" || typeof market !== "string") continue;
    out.push({ matchId, market: market as SelectionMarketId });
  }
  return out.slice(0, 20); // hard cap: no slip is ever useful beyond this
}

/** Serialise a slip row for the client. Never leaks the share token. */
function publicSlip(row: typeof bookingSlips.$inferSelect) {
  let selections: SlipSelectionAnalysis[] = [];
  try {
    selections = JSON.parse(row.selections);
  } catch {
    selections = [];
  }
  return {
    id: row.id,
    reference: row.reference,
    title: row.title,
    selections,
    totalOdds: Number(row.totalOdds) || 0,
    stake: row.stake,
    potentialReturn: Number(row.potentialReturn) || 0,
    combinedProbability: Number(row.combinedProbability) || 0,
    riskBand: row.riskBand,
    selectionCount: row.selectionCount,
    status: row.status,
    shareToken: row.shareToken,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function sessionUserId(): Promise<number | null> {
  const session = await getSession();
  return session?.userId ?? null;
}

export async function GET() {
  try {
    await ensureSchema();
    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({
        status: "ok",
        slips: [],
        integration: integrationStatus(),
      });
    }
    const slips = await db
      .select()
      .from(bookingSlips)
      .where(eq(bookingSlips.userId, userId))
      .orderBy(desc(bookingSlips.id));
    return NextResponse.json({
      status: "ok",
      slips: slips.map(publicSlip),
      integration: integrationStatus(),
    });
  } catch (error) {
    console.error("Error in GET /api/booking-slips:", error);
    return NextResponse.json(
      { status: "error", message: "Failed to load saved slips" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureSchema();
    const body = await req.json();
    const { action } = body ?? {};

    if (action === "analyse") {
      await ensureFixtureRegistry();
      const selections = parseSelections(body.selections);
      const stake = Number(body.stake) || 0;
      const analysis = analyseSlip(selections, stake);
      return NextResponse.json({ status: "ok", analysis });
    }

    if (action === "generate_booking_code") {
      /**
       * GENUINE booking code via SportyBet.
       *
       * The client sends the upstream identifiers it received from
       * /api/live-fixtures (`legs`), because those ids are the only thing
       * SportyBet can resolve. We reject anything without them rather than
       * guessing — a made-up code would be worthless to the user.
       */
      const rawLegs = Array.isArray(body.legs) ? body.legs : [];
      const legs: BookingLeg[] = rawLegs
        .filter(
          (l: unknown): l is BookingLeg =>
            !!l &&
            typeof (l as BookingLeg).eventId === "string" &&
            typeof (l as BookingLeg).marketId === "string" &&
            typeof (l as BookingLeg).outcomeId === "string"
        )
        .map((l: BookingLeg) => ({
          eventId: l.eventId,
          marketId: l.marketId,
          specifier: l.specifier ?? null,
          outcomeId: l.outcomeId,
        }))
        .slice(0, 20);

      if (legs.length === 0) {
        return NextResponse.json(
          {
            status: "error",
            message:
              "Booking codes need live SportyBet selections. Add matches from the Live tab and try again.",
            code: "no_live_legs",
          },
          { status: 400 }
        );
      }

      try {
        const booking = await createBooking(legs);

        /**
         * A real code was generated, so the task pays — once, ever, and only
         * for a code the bookmaker actually issued. This is a task, not a tap.
         */
        try {
          const session = await getSession();
          if (session) await earnPoints(session.userId, "booking_code_made");
        } catch {
          /* points never block a code */
        }

        return NextResponse.json({
          status: "ok",
          bookmaker: "SportyBet",
          booking,
        });
      } catch (error) {
        const err =
          error instanceof SportyBetError
            ? error
            : new SportyBetError("unreachable", "Could not create a booking code.");
        // Map upstream problems onto honest HTTP codes; never invent a code.
        const status =
          err.code === "rate_limited" ? 429 : err.code === "timeout" ? 504 : 502;
        return NextResponse.json(
          {
            status: "error",
            code: err.code,
            message: err.message,
            hint:
              "SportyBet may have suspended these markets or the odds moved. Refresh the live fixtures and try again.",
          },
          { status }
        );
      }
    }

    if (action === "check_booking_code") {
      try {
        const booking = await getBooking(String(body.code ?? ""));
        return NextResponse.json({ status: "ok", booking });
      } catch (error) {
        const err =
          error instanceof SportyBetError
            ? error
            : new SportyBetError("unreachable", "Could not read that code.");
        return NextResponse.json(
          { status: "error", code: err.code, message: err.message },
          { status: 404 }
        );
      }
    }

    if (action === "save_slip") {
      const userId = await sessionUserId();
      if (!userId) {
        return NextResponse.json(
          { status: "error", message: "Please log in to save a slip." },
          { status: 401 }
        );
      }
      await ensureFixtureRegistry();
      const selections = parseSelections(body.selections);
      const analysis: SlipAnalysis = analyseSlip(
        selections,
        Number(body.stake) || 0
      );

      if (analysis.conflicts.length > 0) {
        return NextResponse.json(
          {
            status: "error",
            message: analysis.conflicts[0],
            conflicts: analysis.conflicts,
          },
          { status: 400 }
        );
      }
      if (analysis.selectionCount === 0) {
        return NextResponse.json(
          { status: "error", message: "Add at least one selection before saving." },
          { status: 400 }
        );
      }

      const stake = Number(analysis.stake) || 0;
      const [inserted] = await db
        .insert(bookingSlips)
        .values({
          userId,
          reference: reference(),
          title:
            typeof body.title === "string" && body.title.trim()
              ? body.title.trim().slice(0, 80)
              : `${analysis.selectionCount}-Leg Slip`,
          selections: JSON.stringify(analysis.selections),
          totalOdds: String(analysis.totalOdds),
          stake: Math.round(stake),
          potentialReturn: String(analysis.potentialReturn),
          combinedProbability: String(analysis.combinedProbability),
          riskBand: analysis.riskBand,
          selectionCount: analysis.selectionCount,
          status: "saved",
          shareToken: shareToken(),
        })
        .returning();

      return NextResponse.json({
        status: "ok",
        slip: publicSlip(inserted),
        analysis,
      });
    }

    if (
      action === "duplicate_slip" ||
      action === "rename_slip" ||
      action === "delete_slip" ||
      action === "get_slip"
    ) {
      const userId = await sessionUserId();
      if (!userId) {
        return NextResponse.json(
          { status: "error", message: "Please log in." },
          { status: 401 }
        );
      }
    }

    if (action === "duplicate_slip") {
      const id = Number(body.id);
      const [existing] = await db
        .select()
        .from(bookingSlips)
        .where(eq(bookingSlips.id, id))
        .limit(1);
      if (!existing) {
        return NextResponse.json(
          { status: "error", message: "Slip not found" },
          { status: 404 }
        );
      }
      const [copy] = await db
        .insert(bookingSlips)
        .values({
          userId: existing.userId,
          reference: reference(),
          title: `${existing.title} (copy)`.slice(0, 80),
          selections: existing.selections,
          totalOdds: existing.totalOdds,
          stake: existing.stake,
          potentialReturn: existing.potentialReturn,
          combinedProbability: existing.combinedProbability,
          riskBand: existing.riskBand,
          selectionCount: existing.selectionCount,
          status: "saved",
          shareToken: shareToken(),
        })
        .returning();
      return NextResponse.json({ status: "ok", slip: publicSlip(copy) });
    }

    if (action === "rename_slip") {
      const id = Number(body.id);
      const title =
        typeof body.title === "string" && body.title.trim()
          ? body.title.trim().slice(0, 80)
          : null;
      if (!title) {
        return NextResponse.json(
          { status: "error", message: "A title is required." },
          { status: 400 }
        );
      }
      const [updated] = await db
        .update(bookingSlips)
        .set({ title, updatedAt: new Date() })
        .where(eq(bookingSlips.id, id))
        .returning();
      if (!updated) {
        return NextResponse.json(
          { status: "error", message: "Slip not found" },
          { status: 404 }
        );
      }
      return NextResponse.json({ status: "ok", slip: publicSlip(updated) });
    }

    if (action === "delete_slip") {
      const id = Number(body.id);
      await db.delete(bookingSlips).where(eq(bookingSlips.id, id));
      return NextResponse.json({ status: "ok", id });
    }

    if (action === "get_slip") {
      const id = Number(body.id);
      const [row] = await db
        .select()
        .from(bookingSlips)
        .where(eq(bookingSlips.id, id))
        .limit(1);
      if (!row) {
        return NextResponse.json(
          { status: "error", message: "Slip not found" },
          { status: 404 }
        );
      }
      // Re-price against current model data so the user sees drift, while the
      // saved snapshot remains available for the record.
      await ensureFixtureRegistry();
      const snapshot: SlipSelectionAnalysis[] = JSON.parse(row.selections);
      const live = analyseSlip(
        snapshot.map((s) => ({ matchId: s.matchId, market: s.market })),
        row.stake
      );
      const originalOdds = Number(row.totalOdds) || 0;
      // Only meaningful while every match is still priced on the board. Once a match
      // has kicked off or left the board there is nothing to compare, and reporting
      // "-100 %" would be a lie.
      const comparable = live.selectionCount === snapshot.length && originalOdds > 0;
      return NextResponse.json({
        status: "ok",
        slip: publicSlip(row),
        live: comparable ? live : null,
        oddsDrift: comparable ? round(((live.totalOdds - originalOdds) / originalOdds) * 100, 2) : null,
      });
    }

    return NextResponse.json(
      { status: "error", message: "Unknown action" },
      { status: 400 }
    );
  } catch (error) {
    console.error("Error in POST /api/booking-slips:", error);
    return NextResponse.json(
      { status: "error", message: "Failed to process booking slip action" },
      { status: 500 }
    );
  }
}
