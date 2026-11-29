import { NextRequest, NextResponse } from "next/server";
import { canManageGuildId, manageableGuilds } from "../../../../lib/discord";
import { readSession } from "../../../../lib/session";

type RouteContext = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, context: RouteContext) {
  const session = readSession(request);
  if (!session) return NextResponse.json({ error: "تسجيل الدخول مطلوب." }, { status: 401 });

  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    if (!origin || origin !== request.nextUrl.origin || !request.headers.get("content-type")?.includes("application/json")) {
      return NextResponse.json({ error: "طلب غير مسموح." }, { status: 403 });
    }
  }

  const { path } = await context.params;
  const route = path.join("/");
  const baseUrl = process.env.API_URL || "http://localhost:3001";
  const apiKey = process.env.BOT_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "BOT_API_KEY غير مضبوط." }, { status: 503 });

  let url: string;
  let body: string | undefined;
  let upstreamMethod = request.method;
  let ownerHeader: Record<string, string> = {};
  if (route === "status" && request.method === "GET") {
    url = `${baseUrl}/api/status`;
  } else if (route === "guilds" && request.method === "GET") {
    const [available, response] = await Promise.all([
      manageableGuilds(session),
      fetch(`${baseUrl}/api/guilds`, { headers: { "x-api-key": apiKey }, cache: "no-store" })
    ]);
    if (!response.ok) return NextResponse.json({ error: "تعذر الاتصال بالبوت." }, { status: 502 });
    const botGuilds = await response.json() as Array<{ id: string; name: string; icon: string | null; memberCount: number }>;
    const availableIds = new Set(available.map((guild) => guild.id));
    return NextResponse.json(botGuilds.filter((guild) => availableIds.has(guild.id)));
  } else if (["ai-edit", "rollback"].includes(route) && request.method === "POST") {
    if (!process.env.BOT_OWNER_ID || session.user.id !== process.env.BOT_OWNER_ID) {
      return NextResponse.json({ error: "هذا الإجراء مخصص لمالك البوت." }, { status: 403 });
    }
    const requestBody = await request.text();
    if (requestBody.length > 32_000) return NextResponse.json({ error: "حجم الطلب أكبر من المسموح." }, { status: 413 });
    let data: { guildId?: unknown; request?: unknown };
    try {
      data = JSON.parse(requestBody);
    } catch {
      return NextResponse.json({ error: "JSON غير صالح." }, { status: 400 });
    }
    if (typeof data.guildId !== "string" || !/^\d{17,20}$/.test(data.guildId) || !await canManageGuildId(session, data.guildId)) {
      return NextResponse.json({ error: "لا تملك صلاحية إدارة هذا السيرفر." }, { status: 403 });
    }
    if (route === "ai-edit" && (typeof data.request !== "string" || data.request.length < 1 || data.request.length > 1000)) {
      return NextResponse.json({ error: "اكتب طلب تعديل من 1 إلى 1000 حرف." }, { status: 400 });
    }
    url = `${baseUrl}/api/${route}`;
    upstreamMethod = "POST";
    body = requestBody;
    ownerHeader = { "x-discord-user-id": session.user.id };
  } else {
    const match = route.match(/^guilds\/(\d+)$/);
    if (!match || !["GET", "PUT"].includes(request.method)) {
      return NextResponse.json({ error: "المسار غير موجود." }, { status: 404 });
    }
    if (!await canManageGuildId(session, match[1])) {
      return NextResponse.json({ error: "لا تملك صلاحية إدارة هذا السيرفر." }, { status: 403 });
    }
    url = `${baseUrl}/api/guilds/${match[1]}`;
  }

  if (request.method === "PUT") {
    body = await request.text();
    if (body.length > 32_000) return NextResponse.json({ error: "حجم الإعدادات أكبر من المسموح." }, { status: 413 });
    try {
      JSON.parse(body);
    } catch {
      return NextResponse.json({ error: "JSON غير صالح." }, { status: 400 });
    }
  }

  try {
    const response = await fetch(url, {
      method: upstreamMethod,
      headers: { "x-api-key": apiKey, ...ownerHeader, ...(body ? { "content-type": "application/json" } : {}) },
      body,
      cache: "no-store"
    });
    return new NextResponse(await response.text(), {
      status: response.status,
      headers: { "content-type": response.headers.get("content-type") || "application/json" }
    });
  } catch {
    return NextResponse.json({ error: "خدمة البوت غير متاحة حاليًا." }, { status: 503 });
  }
}

export const GET = proxy;
export const PUT = proxy;
export const POST = proxy;
