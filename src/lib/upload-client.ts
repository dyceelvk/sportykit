/**
 * Sending a file from the browser, in one place.
 *
 * Every uploader in the app goes through here now. The old path asked the server
 * for a presigned R2 URL and PUT the file straight at Cloudflare, which needs a
 * CORS rule on the bucket — one that had never been set — so the browser blocked
 * its own request and the app blamed the connection. This posts the bytes to our
 * own route instead, and reports the server's reason rather than a guess.
 */
export interface UploadResult {
  ok: boolean;
  url?: string;
  message?: string;
}

export async function uploadFile(
  file: File | Blob,
  purpose: "avatar" | "chat" | "voice" = "chat",
  filename?: string
): Promise<UploadResult> {
  const form = new FormData();
  const name =
    filename || (file instanceof File ? file.name : `${purpose}-${Date.now()}`);
  form.append("file", file, name);
  form.append("purpose", purpose);

  let res: Response;
  try {
    res = await fetch("/api/files/upload", { method: "POST", body: form });
  } catch {
    // Only a genuine network failure reaches here now.
    return { ok: false, message: "No connection to Sportykit. Check your network and try again." };
  }

  let data: { status?: string; url?: string; message?: string } | null = null;
  try {
    data = (await res.json()) as { status?: string; url?: string; message?: string };
  } catch {
    data = null;
  }

  if (!res.ok || data?.status !== "ok" || !data.url) {
    return {
      ok: false,
      message: data?.message || `Upload failed (${res.status}). Please try again.`,
    };
  }
  return { ok: true, url: data.url };
}

/**
 * Shrink a picture before sending it.
 *
 * Phone cameras hand over 4–8 MB files that the server would refuse; a profile
 * picture never needs more than 512 px. Anything the browser cannot decode is
 * returned untouched and the server's limit message speaks for itself.
 */
export async function shrinkImage(file: File, maxPx = 512, quality = 0.86): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 1.5 * 1024 * 1024) return file;

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality)
    );
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file; // an exotic format: send it as it came
  }
}
