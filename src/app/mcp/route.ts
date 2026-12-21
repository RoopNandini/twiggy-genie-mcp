export function POST() {
  return Response.json({ error: "MCP is not configured" }, { status: 501 });
}
