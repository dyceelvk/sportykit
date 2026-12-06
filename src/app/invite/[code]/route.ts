import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /invite/<code>
 *
 * The link a player shares. It drops a cookie naming the inviter and sends the
 * visitor to the app — where the welcome screen already promises their 100 coins.
 * The cookie is read by the sign-up handler; nothing is paid until an account
 * actually exists, because a link clicked is not a friend joined.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const clean = String(code || "").trim().toLowerCase().slice(0, 32);

  const url = new URL("/", req.nextUrl.origin);
  if (clean) url.searchParams.set("ref", clean);

  const res = NextResponse.redirect(url);
  if (clean) {
    res.cookies.set("sk_ref", clean, {
      path: "/",
      maxAge: 60 * 60 * 24 * 30, // thirty days: people click a link long before they sign up
      sameSite: "lax",
      httpOnly: false, // the sign-up button may send it along as a field too
    });
  }
  return res;
}
