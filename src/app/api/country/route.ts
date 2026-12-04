// GET /api/country: the visitor's country as two letters, worked out by Vercel from the connection. Nothing is stored.
export function GET(request: Request) {
  const code = request.headers.get("x-vercel-ip-country") ?? "";
  return Response.json({ country: /^[A-Z]{2}$/.test(code) ? code : null }, { headers: { "Cache-Control": "private, max-age=3600" } });
}
