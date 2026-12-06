import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { putObject, mediaUrl } from "@/lib/r2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/files/upload  (multipart: file, purpose?)
 *
 * Takes the picture itself and puts it in R2 from the server.
 *
 * This exists because the presigned direct upload could never work from a
 * browser: R2 needs a CORS rule for a cross-origin PUT, the bucket has none, and
 * the failure surfaced as "check your connection" to somebody whose connection
 * was fine. Routing the bytes through here removes CORS from the picture.
 *
 * Vercel caps a request body at 4.5 MB, so anything larger is refused with a
 * message that says what to do rather than a generic failure.
 */
const MAX_BYTES = 4 * 1024 * 1024;

const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/avif": ".avif",
  "audio/webm": ".webm",
  "audio/mp4": ".m4a",
  "audio/mpeg": ".mp3",
  "audio/ogg": ".ogg",
  "audio/wav": ".wav",
};

const PURPOSES: Record<string, string> = {
  chat: "scraypr/chat",
  voice: "scraypr/voice",
  avatar: "scraypr/avatar",
};

export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { status: "error", message: "That upload did not arrive complete. Try again." },
      { status: 400 }
    );
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ status: "error", message: "No file was attached." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      {
        status: "error",
        message: `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 4 MB — a smaller picture will go straight through.`,
      },
      { status: 413 }
    );
  }

  const contentType = file.type || "application/octet-stream";
  const ext = ALLOWED_TYPES[contentType];
  if (!ext) {
    return NextResponse.json(
      {
        status: "error",
        message: "Unsupported file type. Use JPEG, PNG, WEBP, GIF or AVIF.",
      },
      { status: 415 }
    );
  }

  const purpose = PURPOSES[String(form.get("purpose") ?? "chat")] ?? PURPOSES.chat;
  const key = `${purpose}/${crypto.randomUUID()}${ext}`;

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    await putObject(key, bytes, contentType);
    return NextResponse.json({ status: "ok", key, url: mediaUrl(key), size: bytes.byteLength });
  } catch (error) {
    console.error("R2 upload failed:", error);
    return NextResponse.json(
      {
        status: "error",
        message: "Storage refused that upload. Please try again in a moment.",
      },
      { status: 502 }
    );
  }
}
