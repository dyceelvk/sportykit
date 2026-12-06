import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Cloudflare R2 storage for Sportykit media (stadium photography, predictor
 * chat attachments). R2 exposes an S3-compatible API.
 */
const accountId = process.env.R2_ACCOUNT_ID;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
export const r2Bucket = process.env.R2_BUCKET || "sportykit";

const globalForR2 = globalThis as typeof globalThis & {
  __scrayprR2Client?: S3Client;
};

export const r2 =
  globalForR2.__scrayprR2Client ??
  new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: accessKeyId ?? "",
      secretAccessKey: secretAccessKey ?? "",
    },
  });

if (process.env.NODE_ENV !== "production") {
  globalForR2.__scrayprR2Client = r2;
}

/** Media is read through the app's own `/api/media/[...key]` proxy route. */
export function mediaUrl(key: string) {
  return `/api/media/${key}`;
}

/** Short-lived signed URL so a browser can PUT a file straight into R2. */
export async function presignUpload(key: string, contentType: string) {
  return getSignedUrl(
    r2,
    new PutObjectCommand({
      Bucket: r2Bucket,
      Key: key,
      ContentType: contentType,
    }),
    { expiresIn: 900 }
  );
}

/**
 * Put a file into R2 from the server.
 *
 * The browser used to PUT straight at a presigned URL, which needs a CORS rule on
 * the bucket that this account has never had — the request was blocked before it
 * left the tab, and the app blamed the player's connection. Uploading through our
 * own route removes the browser from the storage path entirely: no CORS, no
 * preflight, nothing for a phone network to break.
 */
export async function putObject(key: string, body: Buffer, contentType: string) {
  await r2.send(
    new PutObjectCommand({
      Bucket: r2Bucket,
      Key: key,
      ContentType: contentType,
      Body: body,
      ContentLength: body.byteLength,
    })
  );
  return key;
}

export async function readObject(key: string) {
  const out = await r2.send(new GetObjectCommand({ Bucket: r2Bucket, Key: key }));
  const bytes = await out.Body?.transformToByteArray();
  return {
    bytes: bytes ? Buffer.from(bytes) : null,
    contentType: out.ContentType || "application/octet-stream",
  };
}
