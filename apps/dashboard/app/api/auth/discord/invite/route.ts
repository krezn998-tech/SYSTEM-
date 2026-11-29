import { NextRequest, NextResponse } from "next/server";

export function GET(request: NextRequest) {
  const clientId = process.env.DISCORD_CLIENT_ID;
  if (!clientId) return NextResponse.redirect(new URL("/?invite=not_configured", request.url));
  const permissionBits = [1, 2, 4, 6, 10, 11, 13, 14, 15, 16, 20, 21, 27, 28, 40]
    .reduce((permissions, bit) => permissions | (1n << BigInt(bit)), 0n);
  const invite = new URL("https://discord.com/oauth2/authorize");
  invite.search = new URLSearchParams({
    client_id: clientId,
    scope: "bot applications.commands",
    permissions: permissionBits.toString(),
    ...(request.nextUrl.searchParams.get("guild_id") ? { guild_id: request.nextUrl.searchParams.get("guild_id")! } : {})
  }).toString();
  return NextResponse.redirect(invite);
}
