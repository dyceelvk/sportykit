"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Coins,
  Trophy,
  Landmark,
  ShieldCheck,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Send,
  Lock,
  Unlock,
} from "lucide-react";

/* ------------------------------- Types ---------------------------------- */

export interface RewardAccountDTO {
  coins: number;
  coinsNaira: number;
  coinsUnlocked: boolean;
  points: number;
  pointsNaira: number;
  betsPlayed: number;
  betsToUnlock: number;
  betsWon: number;
  payoutThreshold: number;
  payoutFloor?: {
    naira: number;
    coins: number;
    points: number;
    coinsRemaining: number;
    progress: number;
  };
  canRequestPayout: boolean;
}

interface RewardEventDTO {
  id: number;
  kind: string;
  coinsDelta: number;
  pointsDelta: number;
  nairaValue: number;
  note: string;
  createdAt: string;
}

interface PayoutAccountDTO {
  bankName: string;
  accountNumber: string;
  accountName: string;
  updatedAt: string;
}

interface PayoutRequestDTO {
  id: number;
  points: number;
  amountNaira: number;
  bankName: string;
  accountNumber: string;
  status: string;
  createdAt: string;
}

const NIGERIAN_BANKS = [
  "Access Bank",
  "Citibank",
  "Ecobank",
  "Fidelity Bank",
  "First Bank of Nigeria",
  "FCMB",
  "Globus Bank",
  "Guaranty Trust Bank (GTB)",
  "Heritage Bank",
  "Keystone Bank",
  "Kuda Microfinance Bank",
  "Moniepoint MFB",
  "Opay",
  "Palmpay",
  "Polaris Bank",
  "Providus Bank",
  "Stanbic IBTC",
  "Standard Chartered",
  "Sterling Bank",
  "SunTrust Bank",
  "Union Bank",
  "United Bank for Africa (UBA)",
  "Unity Bank",
  "Wema Bank",
  "Zenith Bank",
];

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

/* ----------------------------- Component -------------------------------- */

export function RewardsView({ onBack }: { onBack: () => void }) {
  const [account, setAccount] = useState<RewardAccountDTO | null>(null);
  const [events, setEvents] = useState<RewardEventDTO[]>([]);
  const [payoutAccount, setPayoutAccount] = useState<PayoutAccountDTO | null>(null);
  const [requests, setRequests] = useState<PayoutRequestDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");

  const [claimCode, setClaimCode] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/rewards", { cache: "no-store" });
      const data = await res.json();
      if (data.status === "ok") {
        setAccount(data.account);
        setEvents(data.events ?? []);
        setPayoutAccount(data.payoutAccount ?? null);
        setRequests(data.payoutRequests ?? []);
        if (data.payoutAccount) {
          setBankName(data.payoutAccount.bankName);
          setAccountNumber(data.payoutAccount.accountNumber);
          setAccountName(data.payoutAccount.accountName);
        }
      }
    } catch {
      /* keep whatever is on screen */
    } finally {
      setLoading(false);
    }
  }, []);

  // Kick off the first read after paint; state is only written past the first
  // await, so this does not cascade renders inside the effect body.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await load();
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const flash = (kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 5000);
  };

  async function post(body: Record<string, unknown>, url = "/api/rewards") {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.json();
  }

  async function saveAccount() {
    setBusy(true);
    try {
      const data = await post({
        action: "save_payout_account",
        bankName,
        accountNumber,
        accountName,
      });
      if (data.status === "ok") {
        setPayoutAccount(data.payoutAccount);
        setAccount(data.account);
        flash("ok", data.message);
      } else {
        flash("err", data.message);
      }
    } catch {
      flash("err", "Network error saving your account.");
    } finally {
      setBusy(false);
    }
  }

  async function cashOut() {
    setBusy(true);
    try {
      const data = await post({ action: "request_payout" });
      if (data.status === "ok") {
        setAccount(data.account);
        flash("ok", data.message);
        await load();
      } else {
        flash("err", data.message);
      }
    } catch {
      flash("err", "Network error requesting the cash-out.");
    } finally {
      setBusy(false);
    }
  }

  async function claim() {
    if (!claimCode.trim()) return;
    setBusy(true);
    try {
      const data = await post({ action: "claim", code: claimCode.trim() }, "/api/rewards/claim");
      if (data.account) setAccount(data.account);
      flash(data.verdict === "won" ? "ok" : "err", data.message);
      if (data.verdict === "won") {
        setClaimCode("");
        await load();
      }
    } catch {
      flash("err", "Network error checking that code.");
    } finally {
      setBusy(false);
    }
  }

  const progress = account
    ? Math.min(100, Math.round((account.betsPlayed / (account.betsPlayed + account.betsToUnlock || 100)) * 100))
    : 0;

  return (
    <div className="flex flex-col gap-3 px-3 py-3 pb-28">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-9 h-9 rounded-xl bg-[var(--sf-panel)] border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h1 className="text-base font-extrabold text-white">Rewards</h1>
          <p className="text-[10px] text-slate-400">Coins, points and payouts — all server-tracked</p>
        </div>
      </div>

      {toast && (
        <div
          className={`rounded-2xl px-3 py-2 text-[11px] font-semibold border ${
            toast.kind === "ok"
              ? "bg-emerald-500/10 border-emerald-400/40 text-emerald-200"
              : "bg-amber-500/10 border-amber-400/40 text-amber-200"
          }`}
        >
          {toast.text}
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-[11px] text-cyan-300 py-6 justify-center">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading your rewards…
        </div>
      )}

      {account && (
        <>
          {/* Balances */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl p-3 bg-gradient-to-b from-[var(--sf-raise)] to-[var(--sf-panel)] border border-amber-400/30">
              <div className="flex items-center gap-1.5 text-amber-300">
                <Coins className="w-3.5 h-3.5" />
                <span className="text-[9px] font-bold uppercase tracking-wide">Coins</span>
              </div>
              <p className="mt-1 text-xl font-extrabold text-white">
                {account.coins.toLocaleString()}
              </p>
              <p className="text-[10px] text-slate-400">= {naira(account.coinsNaira)}</p>
              <div className="mt-1.5 flex items-center gap-1 text-[9px] font-semibold">
                {account.coinsUnlocked ? (
                  <span className="text-emerald-300 flex items-center gap-1">
                    <Unlock className="w-2.5 h-2.5" /> Unlocked
                  </span>
                ) : (
                  <span className="text-slate-400 flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5" /> Locked
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-2xl p-3 bg-gradient-to-b from-[var(--sf-raise)] to-[var(--sf-panel)] border border-cyan-400/30">
              <div className="flex items-center gap-1.5 text-cyan-300">
                <Trophy className="w-3.5 h-3.5" />
                <span className="text-[9px] font-bold uppercase tracking-wide">Points</span>
              </div>
              <p className="mt-1 text-xl font-extrabold text-white">
                {account.points.toLocaleString()}
              </p>
              <p className="text-[10px] text-slate-400">= {naira(account.pointsNaira)}</p>
              <p className="mt-1.5 text-[9px] text-slate-400">
                {account.canRequestPayout
                  ? `Ready to cash out — floor is ${naira(account.payoutFloor?.naira ?? 200000)}`
                  : `${(account.payoutFloor?.coinsRemaining ?? 0).toLocaleString()} coins to the ${naira(
                      account.payoutFloor?.naira ?? 2000
                    )} floor`}
              </p>
            </div>
          </div>

          {/* Coin unlock progress */}
          <div className="rounded-2xl p-3 bg-[var(--sf-panel)] border border-white/10">
            <div className="flex items-center justify-between">
              <p className="text-[10.5px] font-bold text-slate-200">
                Coins unlock after 100 bets played
              </p>
              <span className="text-[10px] font-bold text-cyan-300">
                {account.betsPlayed}/{account.betsPlayed + account.betsToUnlock}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-purple-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-1.5 text-[9.5px] text-slate-400">
              {account.betsToUnlock > 0
                ? `${account.betsToUnlock} more bets from Sportykit codes to unlock. Coins stay static until then.`
                : "Unlocked. Your coins are now live."}
            </p>
          </div>

          {/* Claim a winning code */}
          <div className="rounded-2xl p-3 bg-[var(--sf-panel)] border border-emerald-400/25 space-y-2">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <p className="text-[11px] font-bold text-white">Claim a winning code</p>
            </div>
            <p className="text-[9.5px] text-slate-400 leading-snug">
              Paste a code you generated here. We check it against SportyBet&apos;s own record and
              credit 150 points per verified win. Codes from other apps can&apos;t be claimed.
            </p>
            <div className="flex gap-1.5">
              <input
                value={claimCode}
                onChange={(e) => setClaimCode(e.target.value.toUpperCase().slice(0, 10))}
                placeholder="e.g. K1T0U2"
                className="flex-1 bg-[var(--sf-raise)] border border-white/10 rounded-xl px-3 py-2 text-[12px] font-bold tracking-widest text-white placeholder:text-slate-500 placeholder:tracking-normal focus:outline-none focus:border-emerald-400/50"
              />
              <button
                type="button"
                disabled={busy || !claimCode.trim()}
                onClick={claim}
                className="px-3 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold disabled:opacity-40 cursor-pointer flex items-center gap-1"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Verify
              </button>
            </div>
          </div>

          {/* Payout account */}
          <div className="rounded-2xl p-3 bg-[var(--sf-panel)] border border-white/10 space-y-2">
            <div className="flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5 text-cyan-400" />
              <p className="text-[11px] font-bold text-white">Payout account</p>
            </div>
            <p className="text-[9.5px] text-slate-400 leading-snug">
              Saved on our servers. Our staff transfer your ₦2,000 straight to this account — no
              card details, no wallet, we never ask for your SportyBet login.
            </p>

            <select
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="w-full bg-[var(--sf-raise)] border border-white/10 rounded-xl px-3 py-2 text-[12px] text-white focus:outline-none focus:border-cyan-400/50"
            >
              <option value="">Choose your bank…</option>
              {NIGERIAN_BANKS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <input
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10))}
              inputMode="numeric"
              placeholder="10-digit account number"
              className="w-full bg-[var(--sf-raise)] border border-white/10 rounded-xl px-3 py-2 text-[12px] text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
            />
            <input
              value={accountName}
              onChange={(e) => setAccountName(e.target.value.slice(0, 80))}
              placeholder="Name on the account"
              className="w-full bg-[var(--sf-raise)] border border-white/10 rounded-xl px-3 py-2 text-[12px] text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
            />

            <button
              type="button"
              disabled={busy}
              onClick={saveAccount}
              className="w-full py-2 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[11px] font-bold disabled:opacity-50 cursor-pointer"
            >
              {payoutAccount ? "Update payout account" : "Save payout account"}
            </button>

            {payoutAccount && (
              <p className="text-[9.5px] text-emerald-300">
                Saved: {payoutAccount.bankName} · {payoutAccount.accountNumber} ·{" "}
                {payoutAccount.accountName}
              </p>
            )}
          </div>

          {/* Cash out */}
          <div className="rounded-2xl p-3 bg-gradient-to-b from-[var(--sf-panel)] to-[var(--sf-panel)] border border-purple-400/30 space-y-2">
            <p className="text-[11px] font-bold text-white">Cash out</p>
            <p className="text-[9.5px] text-slate-400">
              Cash-out starts at {naira(account.payoutFloor?.naira ?? 2000)} —{" "}
              {(account.payoutFloor?.coins ?? 200_000).toLocaleString()} coins. Staff transfer it to the
              account below.
            </p>
            <button
              type="button"
              disabled={busy || !account.canRequestPayout || !payoutAccount}
              onClick={cashOut}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 text-white text-[12px] font-extrabold disabled:opacity-40 disabled:from-slate-600 disabled:to-slate-600 cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {account.canRequestPayout
                ? `Cash out ${naira(account.pointsNaira)}`
                : `${(account.payoutFloor?.coinsRemaining ?? 0).toLocaleString()} coins to go`}
            </button>
            {!payoutAccount && (
              <p className="text-[9px] text-amber-300 flex items-start gap-1">
                <AlertTriangle className="w-2.5 h-2.5 mt-0.5 shrink-0" />
                Add your payout account before cashing out.
              </p>
            )}
          </div>

          {/* Requests */}
          {requests.length > 0 && (
            <div className="rounded-2xl p-3 bg-[var(--sf-panel)] border border-white/10 space-y-1.5">
              <p className="text-[10.5px] font-bold text-slate-200">Payout history</p>
              {requests.map((r) => (
                <div key={r.id} className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300">
                    {naira(r.amountNaira)} → {r.bankName}
                  </span>
                  <span
                    className={`font-bold ${
                      r.status === "paid" ? "text-emerald-300" : "text-amber-300"
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Ledger */}
          <div className="rounded-2xl p-3 bg-[var(--sf-panel)] border border-white/10 space-y-1.5">
            <p className="text-[10.5px] font-bold text-slate-200">Activity</p>
            {events.length === 0 && (
              <p className="text-[10px] text-slate-500">Nothing yet — your first bet starts this.</p>
            )}
            {events.map((e) => (
              <div key={e.id} className="flex items-start justify-between gap-2 text-[10px]">
                <span className="text-slate-300 leading-snug flex-1">{e.note}</span>
                <span className="shrink-0 font-bold">
                  {e.pointsDelta !== 0 && (
                    <span className={e.pointsDelta > 0 ? "text-emerald-300" : "text-amber-300"}>
                      {e.pointsDelta > 0 ? "+" : ""}
                      {e.pointsDelta} pts
                    </span>
                  )}
                  {e.coinsDelta !== 0 && (
                    <span className="ml-1.5 text-amber-300">
                      {e.coinsDelta > 0 ? "+" : ""}
                      {e.coinsDelta} coins
                    </span>
                  )}
                </span>
              </div>
            ))}
          </div>

          <p className="text-[9px] text-slate-500 leading-snug text-center px-2">
            Coins and points are held on Sportykit&apos;s server. Nothing here is a promise of profit.
            Betting involves risk — 18+.
          </p>
        </>
      )}
    </div>
  );
}
