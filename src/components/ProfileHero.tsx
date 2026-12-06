"use client";

import React, { useRef, useState } from "react";
import { Camera, Check, Copy, Loader2, ShieldCheck } from "lucide-react";
import { SportykitLogo } from "./SportykitGraphics";
import { shrinkImage, uploadFile } from "@/lib/upload-client";

/**
 * Profile hero with the permanent user code and an avatar uploader.
 *
 * The picture goes straight to R2 through the presigned upload route, then the
 * app-route URL is saved against the account, so it survives reinstalls and
 * shows up in other people's chat lists.
 */
export function ProfileHero({
  username,
  email,
  membershipTier,
  userCode,
  avatarUrl,
  fullName,
  onAvatarChanged,
}: {
  username: string;
  email: string;
  membershipTier: string;
  userCode?: string | null;
  avatarUrl?: string | null;
  fullName?: string;
  onAvatarChanged?: (url: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(avatarUrl ?? null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  async function upload(picked: File) {
    if (!picked.type.startsWith("image/")) return;
    setBusy(true);
    setError(null);
    try {
      // Phone cameras hand over files far bigger than anyone needs for a 76 px
      // avatar, and bigger than the server will accept. Shrink first.
      const file = await shrinkImage(picked, 512);
      const result = await uploadFile(file, "avatar", "avatar.jpg");
      if (!result.ok || !result.url) {
        setError(result.message ?? "That picture couldn't be uploaded.");
        return;
      }
      const save = await fetch("/api/scraypr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_avatar", avatarUrl: result.url }),
      });
      const saved = await save.json();
      if (saved.status === "ok") {
        setUrl(result.url);
        onAvatarChanged?.(result.url);
      } else {
        setError(saved.message ?? "Couldn't save that picture.");
      }
    } catch {
      setError("That picture couldn't be uploaded. Try another one.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function copyCode() {
    if (!userCode) return;
    try {
      await navigator.clipboard.writeText(userCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Copy failed — long-press the code to copy it.");
    }
  }

  return (
    <div className="flex flex-col items-center text-center py-2">
      <div className="relative">
        <div className="h-[76px] w-[76px] rounded-full border border-[var(--sf-line2)] bg-[var(--sf-field)] p-1">
          <div className="w-full h-full rounded-full bg-[var(--sf-panel)] flex items-center justify-center overflow-hidden">
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="Your profile picture" className="w-full h-full object-cover" />
            ) : (
              <SportykitLogo size={48} />
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--sf-line2)] bg-[var(--sf-raise)] text-[var(--sf-muted)] cursor-pointer disabled:opacity-60"
          aria-label="Change profile picture"
          title="Change profile picture"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
      </div>

      <h2 className="mt-3 text-[15px] font-semibold text-[var(--sf-ink)]">{username || "SportykitUser"}</h2>
      {fullName && <p className="text-[11px] text-[var(--sf-muted)]">{fullName}</p>}
      <p className="text-[11px] text-[var(--sf-quiet)]">{email}</p>

      <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--sf-line)] px-2.5 py-1">
        <ShieldCheck className="h-3 w-3 text-[var(--sf-quiet)]" />
        <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[var(--sf-muted)]">{membershipTier || "Free Member"}</span>
      </div>

      {userCode && (
        <button
          type="button"
          onClick={() => void copyCode()}
          className="mt-2.5 inline-flex items-center gap-2 rounded-lg border border-[var(--sf-line)] bg-[var(--sf-field)] px-2.5 py-1.5 cursor-pointer"
          title="Copy your user code"
        >
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--sf-quiet)]">
            Code
          </span>
          <span className="font-mono text-[11px] font-medium tracking-[0.1em] text-[var(--sf-ink)]">{userCode}</span>
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Copy className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>
      )}

      {error && <p className="mt-1.5 text-[10px] text-amber-300 max-w-xs">{error}</p>}
      <p className="mt-1 max-w-[240px] text-[9.5px] leading-snug text-[var(--sf-quiet)]">
        This code is permanent. Share it so people can find you and start a chat.
      </p>
    </div>
  );
}
