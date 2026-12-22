import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { AuthError, authorize } from "@/domain/auth";
import { commerceServer } from "@/mcp/server";

export const runtime = "nodejs";

function reject(status: number, message: string, headers: Record<string, string> = {}) {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } },
    { status, headers: { "Cache-Control": "no-store", ...headers } });
}

async function handle(request: Request) {
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== (process.env.MCP_ALLOWED_ORIGIN || new URL(request.url).origin)) {
    return reject(403, "Origin not allowed");
  }
  try {
    const run = await authorize(request);
    if (request.method !== "POST") return reject(405, "Use POST for stateless MCP", { Allow: "POST" });
    const server = commerceServer(run);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      const response = await transport.handleRequest(request);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } finally {
      await server.close();
    }
  } catch (error) {
    if (error instanceof AuthError) {
      return reject(401, error.message, { "WWW-Authenticate": 'Bearer realm="twiggy"' });
    }
    return reject(500, "MCP request failed");
  }
}

export { handle as GET, handle as POST, handle as DELETE };
