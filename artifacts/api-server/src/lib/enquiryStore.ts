import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import { pool } from "@workspace/db";
import type { CreateEnquiryDraftBody } from "@workspace/api-zod";
import type { z } from "zod";
type EnquiryInput = z.infer<typeof CreateEnquiryDraftBody>;

const hash = (input: string) =>
  createHash("sha256").update(input).digest("hex");
function mac(input: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("Draft service unavailable");
  return createHmac("sha256", secret)
    .update("enquiry:v1:" + input)
    .digest("base64url");
}
export async function purgeDrafts() {
  await pool.query(
    "DELETE FROM enquiry_drafts WHERE expires_at <= clock_timestamp()",
  );
}
export async function allowAttempt(ip: string, action: string, limit: number) {
  const result = await pool.query(
    `INSERT INTO enquiry_drafts(key,expires_at)
    VALUES ($1,now()+interval '10 minutes') ON CONFLICT(key) DO UPDATE
    SET attempts=enquiry_drafts.attempts+1 WHERE enquiry_drafts.attempts < $2 RETURNING attempts`,
    [action + ":" + mac(ip), limit],
  );
  return !!result.rowCount;
}
// The key alone never retrieves another person's draft. The capability binds
// the exact normalized input and a fresh per-creation salt, including on retry.
export async function createDraft(id: string, data: EnquiryInput) {
  const key = mac(id),
    nonce = randomBytes(24).toString("base64url");
  const plain = JSON.stringify(data);
  const derive = (salt: string) => mac(JSON.stringify([id, salt, plain]));
  const token = derive(nonce);
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    Buffer.from(token, "base64url"),
    iv,
  );
  const encrypted = Buffer.concat([
    iv,
    cipher.update(plain, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const {
    rows: [row],
  } = await pool.query(
    `INSERT INTO enquiry_drafts(key,nonce,token_hash,payload,expires_at)
    VALUES ($1,$2,$3,$4,now()+interval '30 minutes') ON CONFLICT(key) DO UPDATE SET key=excluded.key
    WHERE enquiry_drafts.payload IS NOT NULL AND enquiry_drafts.expires_at>clock_timestamp()
    RETURNING nonce,token_hash,expires_at`,
    [key, nonce, hash(token), encrypted.toString("base64")],
  );
  if (!row || hash(derive(row.nonce)) !== row.token_hash) return null;
  return { token: derive(row.nonce), expiresAt: row.expires_at.toISOString() };
}
export async function readDraft(token: string) {
  const {
    rows: [row],
  } = await pool.query(
    `SELECT payload,expires_at FROM enquiry_drafts
    WHERE token_hash=$1 AND expires_at>clock_timestamp() AND payload IS NOT NULL`,
    [hash(token)],
  );
  if (!row) return null;
  const bytes = Buffer.from(row.payload, "base64");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(token, "base64url"),
    bytes.subarray(0, 12),
  );
  cipher.setAuthTag(bytes.subarray(-16));
  const data = JSON.parse(
    Buffer.concat([
      cipher.update(bytes.subarray(12, -16)),
      cipher.final(),
    ]).toString(),
  );
  return { data, expiresAt: row.expires_at, challenge: challengeFor(token) };
}
export const challengeFor = (token: string) => mac("review:" + token);
export async function claimDraft(token: string) {
  // Only one process can pass this point. Never automatically retry ambiguous
  // provider outcomes. Erase the content before the first external effect.
  const result = await pool.query(
    `UPDATE enquiry_drafts SET payload=NULL,nonce=NULL,token_hash=NULL
    WHERE token_hash=$1 AND expires_at>clock_timestamp() AND payload IS NOT NULL`,
    [hash(token)],
  );
  return result.rowCount === 1;
}
