/**
 * Supabase Auth (GoTrue) on the RielOS project — the credential store.
 *
 * Sportykit used to hash passwords itself and never talked to an auth service.
 * Credentials now live in Supabase Auth on RielOS (the same project whose
 * Postgres already holds every `scraypr_*` table), so verification emails,
 * password recovery and future SSO all come from one place.
 *
 * The app keeps its own signed cookie session (`@/lib/session`) for app state.
 * That is a deliberate split: Supabase proves who you are, the cookie says the
 * request already passed through this deployment. Nothing about a password
 * ever travels back to the browser after this point.
 *
 * Calls are plain `fetch` against the Auth REST API so there is no extra
 * dependency, and every function degrades to `{ ok: false, reason: "disabled" }`
 * when the keys are absent — which is what keeps local development working
 * without the service.
 */

const URL_BASE = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const ANON_KEY = process.env.SUPABASE_ANON_KEY || SERVICE_KEY;

export type AuthResult =
  | { ok: true; userId: string; email: string }
  | { ok: false; reason: "disabled" | "invalid_credentials" | "already_registered" | "unavailable"; message: string };

export function authConfigured(): boolean {
  return Boolean(URL_BASE && SERVICE_KEY);
}

function headers(key: string): Record<string, string> {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
}

async function call(path: string, init: RequestInit & { key?: string } = {}): Promise<
  { ok: true; body: unknown } | { ok: false; status: number; body: unknown }
> {
  const { key, ...rest } = init;
  try {
    const res = await fetch(`${URL_BASE}/auth/v1${path}`, {
      ...rest,
      headers: { ...headers(key ?? SERVICE_KEY), ...(rest.headers as Record<string, string> | undefined) },
      cache: "no-store",
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, status: res.status, body };
    return { ok: true, body };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      body: { msg: error instanceof Error ? error.message : "network error" },
    };
  }
}

function reasonOf(body: unknown): string {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    const msg = b.msg ?? b.error_description ?? b.message ?? b.error;
    if (typeof msg === "string") return msg;
  }
  return "unexpected auth response";
}

function isDuplicate(body: unknown): boolean {
  const text = reasonOf(body).toLowerCase();
  return (
    text.includes("already") ||
    text.includes("registered") ||
    text.includes("exists") ||
    text.includes("duplicate")
  );
}

/** Create an Auth user without sending mail (email is confirmed by the app's own flow). */
export async function createAuthUser(
  email: string,
  password: string,
  fullName: string
): Promise<AuthResult> {
  if (!authConfigured()) {
    return { ok: false, reason: "disabled", message: "Supabase Auth is not configured." };
  }
  const res = await call("/admin/users", {
    method: "POST",
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, source: "sportykit" },
    }),
  });
  if (!res.ok) {
    if (isDuplicate(res.body)) {
      return { ok: false, reason: "already_registered", message: "That email is already registered." };
    }
    console.error("supabase createAuthUser failed:", res.status, reasonOf(res.body));
    return { ok: false, reason: "unavailable", message: reasonOf(res.body) };
  }
  const user = (res.body as { id?: string; email?: string }) ?? {};
  if (!user.id) return { ok: false, reason: "unavailable", message: "Auth returned no user id." };
  return { ok: true, userId: user.id, email: user.email ?? email };
}

/** Verify an email/password pair. This is the only place a password is checked now. */
export async function verifyAuthPassword(email: string, password: string): Promise<AuthResult> {
  if (!authConfigured()) {
    return { ok: false, reason: "disabled", message: "Supabase Auth is not configured." };
  }
  const res = await call("/token?grant_type=password", {
    method: "POST",
    key: ANON_KEY,
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const text = reasonOf(res.body).toLowerCase();
    if (res.status === 400 && (text.includes("invalid") || text.includes("credentials"))) {
      return { ok: false, reason: "invalid_credentials", message: "Incorrect email or password." };
    }
    if (text.includes("email not confirmed")) {
      return { ok: false, reason: "invalid_credentials", message: "That email is not confirmed yet." };
    }
    console.error("supabase verifyAuthPassword failed:", res.status, reasonOf(res.body));
    return { ok: false, reason: "unavailable", message: reasonOf(res.body) };
  }
  const body = res.body as { user?: { id?: string; email?: string } } | null;
  const user = body?.user;
  if (!user?.id) return { ok: false, reason: "unavailable", message: "Auth returned no user." };
  return { ok: true, userId: user.id, email: user.email ?? email };
}

/** Find an Auth user id by email. Used to adopt accounts that predate the migration. */
export async function findAuthUserByEmail(email: string): Promise<string | null> {
  if (!authConfigured()) return null;
  const res = await call(`/admin/users?page=1&per_page=200&filter=${encodeURIComponent(email)}`);
  if (!res.ok) return null;
  const body = res.body as { users?: Array<{ id: string; email?: string }> } | null;
  const match = (body?.users ?? []).find(
    (u) => (u.email ?? "").toLowerCase() === email.toLowerCase()
  );
  return match?.id ?? null;
}

/**
 * Give an existing Auth user a new password. Used once per legacy account: the
 * first time somebody signs in with a password we still hold an scrypt hash
 * for, that hash is copied into Supabase so the next sign-in is Auth-only.
 */
export async function setAuthPassword(userId: string, password: string): Promise<boolean> {
  if (!authConfigured()) return false;
  const res = await call(`/admin/users/${userId}`, {
    method: "PUT",
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    console.error("supabase setAuthPassword failed:", res.status, reasonOf(res.body));
    return false;
  }
  return true;
}

/**
 * Adopt a legacy account into Supabase Auth: create it, or claim the existing
 * Auth user by giving it the password this person just proved they know.
 */
export async function adoptLegacyAccount(
  email: string,
  password: string,
  fullName: string
): Promise<AuthResult> {
  const created = await createAuthUser(email, password, fullName);
  if (created.ok) return created;
  if (created.reason !== "already_registered") return created;

  const existing = await findAuthUserByEmail(email);
  if (!existing) return created;
  if (!(await setAuthPassword(existing, password))) return created;
  return { ok: true, userId: existing, email };
}

/**
 * Ask GoTrue for a recovery link without letting it send the mail.
 *
 * Supabase's own mailer is fine, but it sends from a shared Supabase address.
 * Generating the link instead means the mail goes out through Resend as
 * support@rielincos.com, which is the address printed in the app.
 */
export async function createRecoveryLink(
  email: string,
  redirectTo: string
): Promise<{ ok: true; link: string } | { ok: false; error: string }> {
  if (!authConfigured()) return { ok: false, error: "Auth is not configured." };
  const res = await call("/admin/generate_link", {
    method: "POST",
    body: JSON.stringify({ type: "recovery", email, redirect_to: redirectTo }),
  });
  if (!res.ok) return { ok: false, error: reasonOf(res.body) };
  const body = res.body as { action_link?: string; properties?: { action_link?: string } } | null;
  const link = body?.action_link ?? body?.properties?.action_link;
  if (!link) return { ok: false, error: "Auth returned no recovery link." };
  return { ok: true, link };
}

/**
 * Password-recovery mail is NOT sent from here any more, and must not be.
 *
 * There used to be a `sendRecoveryEmail` below this line whose `redirect_to` was
 * optional. The Supabase project is shared with Kwovit, so an omitted redirect
 * does not mean "this site" — it means "whatever the project's default is", which
 * is Kwovit's home page. That is exactly how a Sportykit link ends up opening
 * another product. Sportykit now always calls `createRecoveryLink` with its own
 * redirect, which is generated and mailed here under our own sender.
 */
