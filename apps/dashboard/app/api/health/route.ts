export async function GET() {
  try {
    const response = await fetch(`${process.env.API_URL || "http://localhost:3001"}/api/health`, { cache: "no-store" });
    return Response.json(await response.json(), { status: response.status });
  } catch {
    return Response.json({ ok: false, bot: false }, { status: 503 });
  }
}
