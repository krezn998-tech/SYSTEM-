import { NextRequest, NextResponse } from "next/server";
import { readSession } from "../../../../lib/session";

export function GET(request: NextRequest) {
  const session = readSession(request);
  if (!session) return NextResponse.json({ user: null }, { status: 401 });
  return NextResponse.json({ user: session.user });
}
