import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

export const sessionCookie = "system_session";
export const oauthStateCookie = "system_oauth_state";

export interface DiscordSession {
  user: { id: string; username: string; avatar: string | null };
  accessToken: string;
  expiresAt: number;
}

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("SESSION_SECRET must contain at least 32 characters.");
  return value;
}

function encryptionKey() {
  return createHash("sha256").update(secret()).digest();
}

export function encodeSession(session: DiscordSession) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(session), "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function readSession(request: NextRequest): DiscordSession | null {
  const value = request.cookies.get(sessionCookie)?.value;
  if (!value) return null;
  try {
    const [ivValue, tagValue, encryptedValue] = value.split(".");
    if (!ivValue || !tagValue || !encryptedValue) return null;
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivValue, "base64url"));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, "base64url")),
      decipher.final()
    ]).toString("utf8");
    const session = JSON.parse(decrypted) as DiscordSession;
    if (session.expiresAt <= Date.now() || !session.user?.id || !session.accessToken) return null;
    return session;
  } catch {
    return null;
  }
}

export function setSessionCookie(response: NextResponse, session: DiscordSession) {
  response.cookies.set(sessionCookie, encodeSession(session), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(session.expiresAt)
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(sessionCookie, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}
