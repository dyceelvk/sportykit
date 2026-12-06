import { NextRequest, NextResponse } from "next/server";
import { assessAuthAttempt, logBotEvent, tooManyAttempts } from "@/lib/bot-guard";
import { verifyTurnstile } from "@/lib/turnstile";
import {
  adoptLegacyAccount,
  authConfigured,
  createAuthUser,
  createRecoveryLink,
  findAuthUserByEmail,
  setAuthPassword,
  verifyAuthPassword,
} from "@/lib/supabase-auth";
import { recoveryMail, sendMail, welcomeMail } from "@/lib/mail";
import { grantWelcomeBonus, WELCOME_POINTS } from "@/lib/points";
import { payReferral } from "@/lib/referrals";
import crypto from "crypto";
import {
  createSessionToken,
  getSession,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/session";
import { db } from "@/db";
import {
  users,
  userPredictions,
  savedMatches,
  chatConversations,
  chatMessages,
} from "@/db/schema";
import { eq, desc, asc } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { isAdmin } from "@/lib/admin";
import { adjustPoints, earnPoints, pointsFor } from "@/lib/points";
import {
  INITIAL_CHAT_CONVERSATIONS,
  INITIAL_CHAT_MESSAGES,
} from "@/lib/chat-seed";
import {
  ensureAvatarColumn,
  ensureUserCode,
  profileFor,
  setAvatar,
  readAiQuota,
} from "@/lib/social";

let initialized = false;

/**
 * Passwords are stored as `salt:hex(scrypt)` so raw credentials never touch the database.
 * Legacy plaintext hashes are still accepted for backwards compatibility with older seeds.
 */
/** The old seed account's published credential — refused at login (see the login action). */
const DEMO_ACCOUNT = { email: "user@scraypr.app", password: "scraypr2026" } as const;

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  if (!stored) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) {
    // Legacy plaintext fallback for rows created before hashing was introduced.
    return stored === password;
  }
  try {
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, "hex");
    return (
      candidate.length === expected.length &&
      crypto.timingSafeEqual(candidate, expected)
    );
  } catch {
    return false;
  }
}

/**
 * Shape returned to the client. The password hash is a server-only secret and
 * must never be serialised into an API response.
 */
function publicUser(
  user: typeof users.$inferSelect | null | undefined,
  extra: { userCode?: string | null; avatarUrl?: string | null; points?: number } = {}
) {
  if (!user) return user;
  return {
    id: user.id,
    fullName: user.fullName,
    username: user.username,
    email: user.email,
    membershipTier: user.membershipTier,
    // Live loyalty balance from the points ledger (never the legacy column).
    walletPoints: extra.points ?? user.walletPoints,
    pushNotifications: user.pushNotifications,
    soundAlerts: user.soundAlerts,
    darkMode: user.darkMode,
    language: user.language,
    avatarUrl: extra.avatarUrl ?? null,
    userCode: extra.userCode ?? null,
    createdAt: user.createdAt,
  };
}

/** Points payload for bootstrap — a ledger failure must not blank the shell. */
async function pointsPayload(userId: number) {
  try {
    return await pointsFor(userId);
  } catch {
    return null;
  }
}

/** Attach the signed session cookie to a successful auth response. */
function withSession(res: NextResponse, userId: number): NextResponse {
  res.cookies.set(SESSION_COOKIE, createSessionToken(userId), sessionCookieOptions);
  return res;
}

/**
 * Resolve the signed-in user from the session cookie.
 *
 * This is what stops the "sign up again" loop: the client asks who it is, and if
 * a valid session exists it gets the real account back with `authenticated: true`
 * instead of being shown the welcome/sign-up flow.
 */
async function currentUser() {
  const session = await getSession();
  if (!session) return { user: null, authenticated: false };

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);

  if (!user) return { user: null, authenticated: false };
  return { user, authenticated: true };
}

/** The Supabase Auth id linked to a local account, if the link exists yet. */
async function supabaseUidFor(userId: number): Promise<string | null> {
  const result = await db.execute(
    sql`SELECT supabase_uid FROM scraypr_users WHERE id = ${userId} LIMIT 1`
  );
  const row = (result as unknown as { rows: Array<{ supabase_uid: string | null }> }).rows[0];
  return row?.supabase_uid ?? null;
}

async function linkSupabaseUid(userId: number, uid: string): Promise<void> {
  await db.execute(
    sql`UPDATE scraypr_users SET supabase_uid = ${uid} WHERE id = ${userId} AND (supabase_uid IS NULL OR supabase_uid <> ${uid})`
  );
}

async function ensureSchemaAndSeed() {
  if (initialized) return;

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_users (
      id SERIAL PRIMARY KEY,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      membership_tier TEXT NOT NULL DEFAULT 'Sportykit Member',
      wallet_points INTEGER NOT NULL DEFAULT 2450,
      push_notifications BOOLEAN NOT NULL DEFAULT TRUE,
      sound_alerts BOOLEAN NOT NULL DEFAULT TRUE,
      dark_mode BOOLEAN NOT NULL DEFAULT TRUE,
      language TEXT NOT NULL DEFAULT 'English',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  // Credentials live in Supabase Auth (RielOS); this is the join back to them.
  await db.execute(
    sql`ALTER TABLE scraypr_users ADD COLUMN IF NOT EXISTS supabase_uid TEXT`
  );
  await db.execute(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS scraypr_users_supabase_uid_idx ON scraypr_users (supabase_uid) WHERE supabase_uid IS NOT NULL`
  );

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_user_predictions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL DEFAULT 1,
      match_id TEXT NOT NULL,
      match_title TEXT NOT NULL,
      league_name TEXT NOT NULL,
      kickoff TEXT NOT NULL,
      picked_outcome TEXT NOT NULL,
      picked_label TEXT NOT NULL,
      predicted_score TEXT NOT NULL DEFAULT '2 - 1',
      confidence INTEGER NOT NULL DEFAULT 85,
      stake_points INTEGER NOT NULL DEFAULT 100,
      status TEXT NOT NULL DEFAULT 'Active Pick',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_saved_matches (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL DEFAULT 1,
      match_id TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_chat_conversations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      handle TEXT NOT NULL,
      avatar_color TEXT NOT NULL,
      avatar_initials TEXT NOT NULL,
      is_online BOOLEAN NOT NULL DEFAULT TRUE,
      unread_count INTEGER NOT NULL DEFAULT 0,
      role_tag TEXT NOT NULL DEFAULT 'Verified Predictor',
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS scraypr_chat_messages (
      id SERIAL PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_type TEXT NOT NULL,
      content TEXT NOT NULL,
      image_url TEXT,
      timestamp_label TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  // NOTE: this used to seed a default account (user@scraypr.app, password in this
  // public file), plus made-up predictions and saved matches attached to "user 1".
  // None of that is created any more: the first real sign-up is user 1 and starts
  // clean. See DEMO_ACCOUNT below for how the old credential is refused.

  // Seed default chat conversations & messages if empty
  const existingConvs = await db.select().from(chatConversations).limit(1);
  if (existingConvs.length === 0) {
    for (const conv of INITIAL_CHAT_CONVERSATIONS) {
      await db.insert(chatConversations).values(conv);
    }
    for (const msg of INITIAL_CHAT_MESSAGES) {
      await db.insert(chatMessages).values(msg);
    }
  }

  initialized = true;
}

export async function GET() {
  try {
    await ensureSchemaAndSeed();

    // Session-aware: `authenticated` tells the client whether to show the app or
    // the welcome/sign-up flow. A signed-in user is NEVER sent back to sign up.
    const { user: sessionUser, authenticated } = await currentUser();
    const predictions = sessionUser
      ? await db
          .select()
          .from(userPredictions)
          .where(eq(userPredictions.userId, sessionUser.id))
          .orderBy(desc(userPredictions.id))
      : [];
    const saved = sessionUser
      ? await db
          .select()
          .from(savedMatches)
          .where(eq(savedMatches.userId, sessionUser.id))
      : [];
    const conversations = await db.select().from(chatConversations);
    const messages = await db
      .select()
      .from(chatMessages)
      .orderBy(asc(chatMessages.id));

    // Carry the permanent code + avatar on the bootstrap payload too, so the
    // code is on screen the moment the app opens.
    const bootstrapProfile = sessionUser ? await profileFor(sessionUser.id) : null;
    const bootstrapPoints = bootstrapProfile?.walletPoints ?? 0;

    return NextResponse.json({
      status: "ok",
      authenticated,
      // Unlocks the operator console (stream servers) on the Account screen.
      isAdmin: authenticated ? await isAdmin() : false,
      // Today's AI allowance, so the chat header can show it before the first
      // message of the day.
      aiQuota: sessionUser
        ? await readAiQuota(sessionUser.id)
        : { used: 0, limit: 10, remaining: 10, resetsAt: "" },
      user: publicUser(sessionUser, {
        userCode: bootstrapProfile?.userCode ?? null,
        avatarUrl: bootstrapProfile?.avatarUrl ?? null,
        points: bootstrapPoints,
      }),
      // The header pill, the Account screen and the earn table all read this.
      points: sessionUser ? await pointsPayload(sessionUser.id) : null,
      predictions,
      savedMatchIds: saved.map((s) => s.matchId),
      conversations,
      messages,
    });
  } catch (error) {
    console.error("Error in GET /api/scraypr:", error);
    return NextResponse.json(
      { status: "error", message: "Failed to load Sportykit state" },
      { status: 500 }
    );
  }
}


/**
 * Every path that creates an account or opens a session goes through here.
 *
 * Turnstile is the gate (a real browser solves it), and the guard is the memory
 * (velocity, script user agents, repeated failures). Both must pass before the
 * password is even compared.
 */
async function gateAuth(
  req: NextRequest,
  action: "signup" | "login",
  body: { turnstileToken?: string; email?: string }
): Promise<NextResponse | null> {
  const verdict = await assessAuthAttempt(req, action, body?.email ?? null);

  if (await tooManyAttempts(req, action, action === "signup" ? 12 : 30)) {
    verdict.score = Math.max(verdict.score, 80);
    verdict.reasons.push("over the attempt budget for this ip");
    verdict.blocked = true;
  }

  const turnstile = await verifyTurnstile(body?.turnstileToken, verdict.facts.ip);
  if (!turnstile.ok) verdict.reasons.push(`turnstile: ${(turnstile.codes ?? []).join("/")}`);
  const blocked = verdict.blocked || !turnstile.ok;

  await logBotEvent({ kind: "auth", action, verdict, blocked });
  if (!blocked) return null;

  // One response for both causes: a script learns nothing about which net caught it.
  return NextResponse.json(
    {
      status: "error",
      code: "challenge_required",
      message:
        "We could not verify this request. Please complete the verification below and try again.",
    },
    { status: 403, headers: { "cache-control": "no-store" } }
  );
}

/**
 * Find an account from whatever the person typed into the sign-in box.
 *
 * People know one of three things about their account: the email they signed up
 * with, the username the app gave them, or the SCR code they were told to share.
 * Asking for the email alone locked out anyone who had memorised only the code —
 * including the account that runs this app. All three now work, in this order:
 * a code-shaped string is tried as a code, then as a username; anything with an
 * `@` is an email.
 */
async function findAccountByIdentifier(raw: string) {
  const value = raw.trim();
  if (!value) return null;

  if (value.includes("@")) {
    const [byEmail] = await db
      .select()
      .from(users)
      .where(eq(users.email, value.toLowerCase()))
      .limit(1);
    return byEmail ?? null;
  }

  const compact = value.replace(/\s+/g, "").toUpperCase();
  if (/^(SCR-)?[A-Z0-9]{4,10}$/.test(compact)) {
    const code = compact.startsWith("SCR-") ? compact : `SCR-${compact}`;
    try {
      const found = await db.execute<{ user_id: number }>(
        sql`SELECT user_id FROM scraypr_user_codes WHERE UPPER(user_code) = ${code} LIMIT 1`
      );
      const userId = Number(found.rows[0]?.user_id ?? 0);
      if (userId) {
        const [byCode] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
        if (byCode) return byCode;
      }
    } catch {
      /* social schema not created yet — fall through to the username */
    }
  }

  const [byName] = await db
    .select()
    .from(users)
    .where(sql`LOWER(${users.username}) = ${value.toLowerCase()}`)
    .limit(1);
  return byName ?? null;
}

export async function POST(req: NextRequest) {
  try {
    await ensureSchemaAndSeed();
    const body = await req.json();
    const { action } = body;

    if (action === "signup" || action === "login") {
      const refused = await gateAuth(req, action, body);
      if (refused) return refused;
    }

    if (action === "signup") {
      const { fullName, email, password } = body;
      if (!fullName || !email || !password) {
        return NextResponse.json(
          { status: "error", message: "All fields are required." },
          { status: 400 }
        );
      }
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail.includes("@") || !cleanEmail.includes(".")) {
        return NextResponse.json(
          { status: "error", message: "Please enter a valid email address." },
          { status: 400 }
        );
      }
      if (String(password).length < 6) {
        return NextResponse.json(
          { status: "error", message: "Password must be at least 6 characters." },
          { status: 400 }
        );
      }

      // An existing email is a login, not a sign-up. Returning a clear 409 means
      // the user is never silently logged into somebody else's account.
      const [existingEmail] = await db
        .select()
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);
      if (existingEmail) {
        return NextResponse.json(
          {
            status: "error",
            message:
              "An account with this email already exists. Please log in instead.",
            code: "email_taken",
          },
          { status: 409 }
        );
      }

      // Usernames must stay unique too, so `Alex` and `Alex` don't collide.
      const baseUsername =
        fullName.replace(/\s+/g, "") || cleanEmail.split("@")[0] || "SportykitUser";
      let username = baseUsername;
      for (let attempt = 1; attempt < 50; attempt++) {
        const [taken] = await db
          .select()
          .from(users)
          .where(eq(users.username, username))
          .limit(1);
        if (!taken) break;
        username = `${baseUsername}${attempt + 1}`;
      }

      // Credentials are created in Supabase Auth on RielOS first. If Auth refuses
      // (duplicate in Auth but not here), the sign-up stops rather than creating a
      // local account nobody can ever log into.
      let authUserId: string | null = null;
      if (authConfigured()) {
        const auth = await createAuthUser(
          cleanEmail,
          String(password),
          String(fullName).trim()
        );
        if (!auth.ok) {
          if (auth.reason === "already_registered") {
            return NextResponse.json(
              {
                status: "error",
                message:
                  "An account with this email already exists. Please log in instead.",
                code: "email_taken",
              },
              { status: 409 }
            );
          }
          return NextResponse.json(
            {
              status: "error",
              message:
                "We could not finish setting up your account. Please try again in a moment.",
              code: "auth_unavailable",
            },
            { status: 503 }
          );
        }
        authUserId = auth.userId;
      }

      // Always INSERT a new account — the old code overwrote the single existing
      // row, which is why every sign-up looked like it destroyed the account.
      const [created] = await db
        .insert(users)
        .values({
          fullName: String(fullName).trim(),
          username,
          email: cleanEmail,
          passwordHash: hashPassword(password),
          // The sign-up bonus the welcome screen promises: 100 coins. The ledger
          // below is the balance the app actually reads; this column is kept in
          // step for anything that still looks at the old field.
          walletPoints: WELCOME_POINTS,
        })
        .returning();

      if (authUserId) await linkSupabaseUid(created.id, authUserId);

      // Every account gets its permanent public code the moment it exists.
      const userCode = await ensureUserCode(created.id);

      // The 100 coins the welcome screen promised, written to the ledger before
      // the response goes out so the first screen they see already shows it. It
      // pays once per account — the index makes a retried sign-up harmless.
      await grantWelcomeBonus(created.id);

      // And if they arrived on a friend's link, the friend is paid now. A failure
      // here is logged, never surfaced: it must not cost them their account.
      const refCode =
        String(body.referralCode ?? "").trim() ||
        String(req.cookies.get("sk_ref")?.value ?? "").trim();
      if (refCode) {
        const paid = await payReferral(refCode, created.id);
        if (!paid.ok) console.warn("[signup] referral not paid:", paid.reason);
      }

      // The welcome mail carries that code, so it survives a lost phone. A mail
      // failure must never cost somebody the account they just created, so it is
      // logged and swallowed.
      void sendMail(welcomeMail(cleanEmail, String(fullName).trim(), userCode)).then((sent) => {
        if (!sent.ok) console.error("welcome mail failed:", sent.error);
      });

      return withSession(
        NextResponse.json({
          status: "ok",
          authenticated: true,
          user: publicUser(created, {
            userCode,
            points: (await pointsPayload(created.id))?.points ?? 0,
          }),
        }),
        created.id
      );
    }

    if (action === "login") {
      const password = body.password;
      // `identifier` is the new field; `email` stays accepted so older clients,
      // and any saved form value, keep working unchanged.
      const typed = String(body.identifier ?? body.email ?? "").trim();
      const cleanEmail = typed.toLowerCase();

      // The seed account that older deployments created had its password published
      // in the (public) source. If it still exists, that exact credential must not
      // open it — whoever wants an account signs up for their own.
      if (cleanEmail === DEMO_ACCOUNT.email && password === DEMO_ACCOUNT.password) {
        return NextResponse.json(
          {
            status: "error",
            message: "That demo account is disabled. Please create your own account.",
            code: "demo_disabled",
          },
          { status: 403 }
        );
      }

      if (!typed) {
        return NextResponse.json(
          { status: "error", message: "Enter your email, username or SCR code." },
          { status: 400 }
        );
      }

      const account = await findAccountByIdentifier(typed);

      if (!account) {
        return NextResponse.json(
          {
            status: "error",
            message:
              "No account matches that email, username or SCR code. Check it, or create an account.",
            code: "no_account",
          },
          { status: 404 }
        );
      }

      // Who says the password is right? Supabase Auth, on RielOS. The local
      // scrypt hash is only consulted for accounts that predate the migration,
      // and the moment one works it is copied into Auth so the next sign-in is
      // Auth-only. Nobody is locked out, and no account keeps two live secrets.
      const localOk = verifyPassword(password || "", account.passwordHash);
      if (authConfigured()) {
        const verdict = await verifyAuthPassword(account.email, String(password ?? ""));
        if (verdict.ok) {
          await linkSupabaseUid(account.id, verdict.userId);
        } else if (verdict.reason === "disabled" || verdict.reason === "unavailable") {
          // Auth is unreachable: fall back to the hash rather than locking the app.
          if (!localOk) {
            return NextResponse.json(
              {
                status: "error",
                message:
                  "We could not verify your sign-in right now. Please try again in a moment.",
                code: "auth_unavailable",
              },
              { status: 503 }
            );
          }
        } else if (localOk) {
          const adopted = await adoptLegacyAccount(
            account.email,
            String(password ?? ""),
            account.fullName
          );
          if (adopted.ok) await linkSupabaseUid(account.id, adopted.userId);
        } else {
          return NextResponse.json(
            {
              status: "error",
              message: "Incorrect password. Please try again.",
              code: "bad_password",
            },
            { status: 401 }
          );
        }
      } else if (!localOk) {
        return NextResponse.json(
          {
            status: "error",
            message: "Incorrect password. Please try again.",
            code: "bad_password",
          },
          { status: 401 }
        );
      }

      const userCode = await ensureUserCode(account.id);
      const profile = await profileFor(account.id);

      return withSession(
        NextResponse.json({
          status: "ok",
          authenticated: true,
          user: publicUser(account, { userCode, avatarUrl: profile?.avatarUrl }),
        }),
        account.id
      );
    }

    if (action === "change_password") {
      /* Changing a password needs the session AND the current password. Without
         the second half, anyone holding a borrowed phone could take the account
         over. Auth is the source of truth; the local hash is kept in step so the
         fallback path keeps working. */
      const session = await getSession();
      if (!session) {
        return NextResponse.json({ status: "error", message: "Sign in first." }, { status: 401 });
      }
      const current = String(body.currentPassword ?? "");
      const next = String(body.newPassword ?? "");
      if (next.length < 8) {
        return NextResponse.json(
          { status: "error", message: "Your new password needs at least 8 characters." },
          { status: 400 }
        );
      }
      const [account] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
      if (!account) {
        return NextResponse.json({ status: "error", message: "Account not found." }, { status: 404 });
      }

      let currentOk = verifyPassword(current, account.passwordHash);
      let authUserId: string | null = null;
      if (authConfigured()) {
        const verdict = await verifyAuthPassword(account.email, current);
        if (verdict.ok) {
          currentOk = true;
          authUserId = verdict.userId;
        }
      }
      if (!currentOk) {
        return NextResponse.json(
          { status: "error", message: "That current password is not right." },
          { status: 401 }
        );
      }

      if (authConfigured()) {
        const uid = authUserId ?? (await findAuthUserByEmail(account.email));
        if (uid) await setAuthPassword(uid, next);
      }
      await db.execute(
        sql`UPDATE scraypr_users SET password_hash = ${hashPassword(next)} WHERE id = ${account.id}`
      );
      return NextResponse.json({ status: "ok", message: "Password changed. Use the new one next time." });
    }

    if (action === "request_reset") {
      const cleanEmail = String(body.email ?? "").trim().toLowerCase();
      if (!cleanEmail.includes("@")) {
        return NextResponse.json(
          { status: "error", message: "Please enter a valid email address." },
          { status: 400 }
        );
      }
      // One answer, whatever happened behind it: whether an address has an
      // account is not something this form gets to reveal. The real cause goes
      // to the log, where it helps us and nobody else.
      // The mail must point at the app's real address. A request can arrive on a
      // preview host or an old alias, and Supabase only honours a redirect it has
      // been told about — so a fallback to the wrong domain is how a reset mail
      // ends up on somebody else's site.
      const origin =
        process.env.PUBLIC_SITE_URL?.replace(/\/$/, "") ||
        (req.nextUrl.hostname.endsWith(".vercel.app") ? req.nextUrl.origin : "https://sportykit.vercel.app");
      const redirectTo = `${origin}/reset-password`;
      const link = await createRecoveryLink(cleanEmail, redirectTo);
      if (!link.ok) {
        console.error("recovery link failed:", link.error);
      } else {
        const sent = await sendMail(recoveryMail(cleanEmail, link.link));
        if (!sent.ok) console.error("recovery mail failed:", sent.error);
      }

      return NextResponse.json({
        status: "ok",
        message:
          "If that email has a Sportykit account, a recovery link is on its way. Give it a few minutes, then check the spam folder.",
        supportEmail: "support@rielincos.com",
      });
    }

    if (action === "session") {
      // Cheap "who am I" probe used on app start. Also hands back the permanent
      // user code so the app can show it without a second round trip.
      const { user: sessionUser, authenticated } = await currentUser();
      let userCode: string | null = null;
      let avatarUrl: string | null = null;
      if (sessionUser) {
        userCode = await ensureUserCode(sessionUser.id);
        const profile = await profileFor(sessionUser.id);
        avatarUrl = profile?.avatarUrl ?? null;
      }
      return NextResponse.json({
        status: "ok",
        authenticated,
        isAdmin: authenticated ? await isAdmin() : false,
        user: publicUser(sessionUser, {
          userCode,
          avatarUrl,
          points: sessionUser ? (await pointsPayload(sessionUser.id))?.points ?? 0 : 0,
        }),
        points: sessionUser ? await pointsPayload(sessionUser.id) : null,
      });
    }

    if (action === "set_avatar") {
      const { user: sessionUser } = await currentUser();
      if (!sessionUser) {
        return NextResponse.json(
          { status: "error", message: "Please log in." },
          { status: 401 }
        );
      }
      const url = typeof body.avatarUrl === "string" ? body.avatarUrl.trim() : "";
      if (!url.startsWith("/api/media/")) {
        return NextResponse.json(
          { status: "error", message: "Upload the picture first." },
          { status: 400 }
        );
      }
      await setAvatar(sessionUser.id, url);
      const profile = await profileFor(sessionUser.id);
      return NextResponse.json({
        status: "ok",
        avatarUrl: url,
        userCode: profile?.userCode ?? null,
      });
    }

    if (action === "logout") {
      const res = NextResponse.json({ status: "ok", authenticated: false });
      res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 });
      return res;
    }

    if (action === "send_message") {
      const { conversationId, content, imageUrl, senderName } = body;
      if (!conversationId || (!content?.trim() && !imageUrl)) {
        return NextResponse.json(
          { status: "error", message: "Message content required" },
          { status: 400 }
        );
      }

      const now = new Date();
      const timestampLabel = now.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      });

      const [inserted] = await db
        .insert(chatMessages)
        .values({
          conversationId,
          senderName: senderName || "SportykitUser",
          senderType: "user",
          content: content?.trim() || "Shared a matchday photo 🏟️",
          imageUrl: imageUrl || null,
          timestampLabel,
        })
        .returning();

      // Clear unread badge for this conversation
      await db
        .update(chatConversations)
        .set({ unreadCount: 0 })
        .where(eq(chatConversations.id, conversationId));

      return NextResponse.json({ status: "ok", message: inserted });
    }

    if (action === "submit_prediction") {
      const {
        matchId,
        matchTitle,
        leagueName,
        kickoff,
        pickedOutcome,
        pickedLabel,
        predictedScore,
        confidence,
        stakePoints,
      } = body;

      const { user: sessionUser } = await currentUser();
      if (!sessionUser) {
        return NextResponse.json(
          { status: "error", message: "Please log in to save a prediction." },
          { status: 401 }
        );
      }

      const [inserted] = await db
        .insert(userPredictions)
        .values({
          userId: sessionUser.id,
          matchId,
          matchTitle,
          leagueName,
          kickoff,
          pickedOutcome,
          pickedLabel,
          predictedScore: predictedScore || "2 - 1",
          confidence: Number(confidence) || 85,
          stakePoints: Number(stakePoints) || 100,
          status: "Active Pick",
        })
        .returning();

      // The stake comes out of the loyalty ledger — the same balance every
      // screen shows. If the player cannot cover it, the pick is still saved but
      // nothing is charged, so a balance can never be driven negative.
      const stake = Number(stakePoints) || 100;
      let afterSubmit = await pointsPayload(sessionUser.id);
      if ((afterSubmit?.points ?? 0) >= stake) {
        await adjustPoints(sessionUser.id, -stake, "prediction_stake", `Pick: ${pickedLabel}`);
        // Predicting pays nothing on its own. The one task here is making your
        // own pick by hand, and it pays exactly once.
        await earnPoints(sessionUser.id, "manual_prediction");
        afterSubmit = await pointsPayload(sessionUser.id);
      }
      const updatedUser = sessionUser;

      return NextResponse.json({
        status: "ok",
        prediction: inserted,
        user: publicUser(updatedUser, { points: afterSubmit?.points ?? 0 }),
        points: afterSubmit,
      });
    }

    if (action === "delete_prediction") {
      const { user: sessionUser } = await currentUser();
      if (!sessionUser) {
        return NextResponse.json(
          { status: "error", message: "Please log in." },
          { status: 401 }
        );
      }
      const { id } = body;
      await db
        .delete(userPredictions)
        .where(eq(userPredictions.id, Number(id)));
      return NextResponse.json({ status: "ok" });
    }

    if (action === "toggle_save_match") {
      const { user: sessionUser } = await currentUser();
      if (!sessionUser) {
        return NextResponse.json(
          { status: "error", message: "Please log in to save matches." },
          { status: 401 }
        );
      }
      const { matchId } = body;
      const existing = await db
        .select()
        .from(savedMatches)
        .where(eq(savedMatches.matchId, matchId));

      if (existing.length > 0) {
        await db
          .delete(savedMatches)
          .where(eq(savedMatches.matchId, matchId));
        return NextResponse.json({ status: "ok", saved: false });
      } else {
        await db
          .insert(savedMatches)
          .values({ userId: sessionUser.id, matchId });
        return NextResponse.json({ status: "ok", saved: true });
      }
    }

    if (action === "update_settings") {
      const {
        pushNotifications,
        soundAlerts,
        darkMode,
        language,
        username,
        fullName,
      } = body;
      const { user: sessionUser } = await currentUser();
      if (!sessionUser) {
        return NextResponse.json(
          { status: "error", message: "Please log in." },
          { status: 401 }
        );
      }
      {
        const current = sessionUser;
        const [updated] = await db
          .update(users)
          .set({
            pushNotifications:
              typeof pushNotifications === "boolean"
                ? pushNotifications
                : current.pushNotifications,
            soundAlerts:
              typeof soundAlerts === "boolean"
                ? soundAlerts
                : current.soundAlerts,
            darkMode:
              typeof darkMode === "boolean" ? darkMode : current.darkMode,
            language: language || current.language,
            username: username || current.username,
            fullName: fullName || current.fullName,
          })
          .where(eq(users.id, current.id))
          .returning();
        return NextResponse.json({ status: "ok", user: publicUser(updated) });
      }
    }

    return NextResponse.json(
      { status: "error", message: "Unknown action" },
      { status: 400 }
    );
  } catch (error) {
    console.error("Error in POST /api/scraypr:", error);
    return NextResponse.json(
      { status: "error", message: "Failed to process action" },
      { status: 500 }
    );
  }
}
