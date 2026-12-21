import { ZodError } from "zod";
import { AuthError } from "@/domain/auth";

export async function body(request: Request) {
  try {
    return await request.json();
  } catch {
    throw new AuthError(400, "Malformed JSON");
  }
}

export async function respond(work: () => Promise<unknown>, status = 200) {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await work(), { status, headers });
  } catch (error) {
    if (error instanceof ZodError) return Response.json({ error: "Invalid input" }, { status: 400, headers });
    if (error instanceof AuthError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("Database or application error", error instanceof Error ? error.name : "unknown");
    return Response.json({ error: "Internal error" }, { status: 500, headers });
  }
}
