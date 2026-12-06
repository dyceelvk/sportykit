"use client";

/**
 * Client-side points bridge.
 *
 * One hook (`usePoints`) reads the balance from the server and exposes
 * `award(action)` so any screen can pay out an action without knowing amounts.
 * Screens that award points all call the same endpoint, so the header pill, the
 * Account screen and the Slip always agree.
 *
 * The balance is never rendered from a constant: if the network is down the hook
 * keeps the last known figure rather than flashing a 0 at the player.
 */

import { useCallback, useEffect, useRef, useState } from "react";

export interface PointsState {
  points: number;
  /** Whole coins: 100 points = 1 coin. */
  coins: number;
  /** Coins as naira: 100 coins = ₦1. */
  naira: number;
  lifetime: number;
  rankLabel: string;
  nextRank: { label: string; at: number; remaining: number } | null;
  todayEarned: number;
  returnedToday: boolean;
  /** The eight one-time tasks and whether each has paid. */
  tasks: { action: string; label: string; points: number; done: boolean; hint: string }[];
  tasksDone: number;
  tasksTotal: number;
  rates: { pointsPerCoin: number; coinsPerNaira: number; pointsPerNaira: number };
  /** Rates the screens render, so no component hardcodes 50 or 100 ever again. */
  returnPoints?: number;
  welcomeCoins?: number;
  referralCoins?: number;
  history: { id: number; action: string; note: string; points: number; at: string }[];
}

export interface AwardToast {
  id: number;
  points: number;
  label: string;
}

let toastSeq = 0;

export function usePoints(opts: { initial?: PointsState | null; userId?: number | null } = {}) {
  const [state, setState] = useState<PointsState | null>(opts.initial ?? null);
  const [toasts, setToasts] = useState<AwardToast[]>([]);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<Set<string>>(new Set());

  const absorb = useCallback((payload: Record<string, unknown> | null) => {
    if (!payload) return;
    setState((prev) => {
      const next = { ...(prev ?? ({} as PointsState)), ...(payload as object) } as PointsState;
      // Never regress to a lower number because of an out-of-order response.
      if (prev && typeof prev.points === "number" && typeof next.points === "number") {
        next.points = Math.max(prev.points, next.points);
      }
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/points", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as Record<string, unknown>;
      if (data.status === "ok") absorb(data);
    } catch {
      /* keep the last known balance */
    }
  }, [absorb]);

  // Fetch once the app knows who is signed in.
  useEffect(() => {
    if (opts.userId === null) return;
    void refresh();
  }, [opts.userId, refresh]);

  const award = useCallback(
    async (action: string, label?: string) => {
      const key = action;
      if (inFlight.current.has(key)) return null;
      inFlight.current.add(key);
      setBusy(true);
      try {
        const res = await fetch("/api/points", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const data = (await res.json()) as {
          status: string;
          ok?: boolean;
          awarded?: number;
          summary?: PointsState;
          message?: string;
        };
        if (data.status !== "ok") return null;
        if (data.summary) absorb(data.summary as unknown as Record<string, unknown>);
        if (data.ok && data.awarded) {
          const toast: AwardToast = {
            id: ++toastSeq,
            points: data.awarded,
            label:
              label ??
              data.summary?.tasks?.find((a) => a.action === action)?.label ??
              "Points earned",
          };
          setToasts((t) => [...t.slice(-2), toast]);
          window.setTimeout(() => {
            setToasts((t) => t.filter((x) => x.id !== toast.id));
          }, 2600);
          return data.awarded;
        }
        return 0;
      } catch {
        return null;
      } finally {
        inFlight.current.delete(key);
        setBusy(false);
      }
    },
    [absorb]
  );

  return { points: state, refresh, award, toasts, busy };
}

/** Compact formatter shared by the header pill and the cards: 2,450 → "2.4k". */
export function formatPoints(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (Math.abs(n) >= 10_000) return `${Math.round(n / 1000)}k`;
  if (Math.abs(n) >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}
