import { NextRequest, NextResponse } from "next/server";
import { oauthStateCookie, setSessionCookie } from "../../../../../lib/session";

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expectedState = request.cookies.get(oauthStateCookie)?.value;
  const redirectUri = process.env.DISCORD_REDIRECT_URI || new URL("/api/auth/discord/callback", request.url).toString();
  const fail = (reason: string) => NextResponse.redirect(new URL(`/?oauth=${reason}`, request.url));
  if (!code || !state || !expectedState || state !== expectedState) return fail("invalid_state");
  if (!process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET) return fail("oauth_not_configured");

  const response = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID || "",
      client_secret: process.env.DISCORD_CLIENT_SECRET || "",
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri
    })
  });
  if (!response.ok) return fail("failed");
  const tokens = await response.json() as { access_token: string; expires_in: number };
  const userResponse = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${tokens.access_token}` }
  });
  if (!userResponse.ok) return fail("failed");
  const user = await userResponse.json() as { id: string; username: string; avatar: string | null };
  const sessionExpiresAt = Date.now() + Math.min(tokens.expires_in, 60 * 60 * 24 * 7) * 1000;
  const result = NextResponse.redirect(new URL("/?oauth=connected", request.url));
  result.cookies.set(oauthStateCookie, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/auth/discord/callback", maxAge: 0 });
  setSessionCookie(result, { user, accessToken: tokens.access_token, expiresAt: sessionExpiresAt });
  return result;
}
