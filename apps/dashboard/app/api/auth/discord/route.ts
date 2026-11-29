import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { oauthStateCookie } from "../../../../lib/session";

export function GET(request: NextRequest) {
  const clientId = process.env.DISCORD_CLIENT_ID;
  if (!clientId || !process.env.DISCORD_CLIENT_SECRET) {
    return NextResponse.redirect(new URL("/?oauth=not_configured", request.url));
  }
  const state = randomBytes(32).toString("hex");
  const redirectUri = process.env.DISCORD_REDIRECT_URI || new URL("/api/auth/discord/callback", request.url).toString();
  const authorization = new URL("https://discord.com/oauth2/authorize");
  authorization.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "identify guilds",
    state
  }).toString();
  const response = NextResponse.redirect(authorization);
  response.cookies.set(oauthStateCookie, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/discord/callback",
    maxAge: 600
  });
  return response;
}
