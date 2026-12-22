import { AuthError, authenticated, authorize } from "@/domain/auth";
import { viewCart } from "@/domain/commerce/cart";
import { account, input, turn } from "@/genie/agent";
import { interpret, parseSearch } from "@/genie/search";
import type { Event } from "@/genie/types";
import { body, respond } from "../respond";
import { ZodError } from "zod";

export function GET(request: Request) {
  return respond(() => authenticated(request, async (db, owner) => ({
    ...await account(db, owner), cart: await viewCart(db, owner),
  })));
}

export async function POST(request: Request) {
  try {
    const run = await authorize(request);
    const data = input.parse(await body(request));
    const encoder = new TextEncoder();
    let closed = false;
    const stream = new ReadableStream({
      cancel() { closed = true; },
      async start(controller) {
        const send = (event: Event) => {
          if (!closed) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        try {
          let query = parseSearch(data.message);
          if (!query.dish && !query.cuisine && !/^(yes|no|track|cancel|add|remove|set|make|review|checkout|clear|preview|order|replace|show|view|place)\b/i.test(data.message)) {
            query = parseSearch(data.message, await interpret(data.message));
          }
          const reply = await run((db, owner) => turn(db, owner, data, query, trace => send({ type: "tool", trace })));
          // Never stream a success statement before PostgreSQL commits.
          for (const delta of reply.text.match(/\S+\s*/g) ?? []) {
            if (closed) break;
            send({ type: "text", delta });
            await new Promise(resolve => setTimeout(resolve, 24));
          }
          send({ type: "done", reply });
        } catch (error) {
          send({ type: "error", message: error instanceof AuthError ? error.message :
            "I couldn’t complete this request. Check your cart before trying again." });
        } finally {
          if (!closed) controller.close();
        }
      },
    });
    return new Response(stream, { headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no",
    } });
  } catch (error) {
    return Response.json({ error: error instanceof AuthError ? error.message : "Invalid request" },
      { status: error instanceof AuthError ? error.status : error instanceof ZodError ? 400 : 500 });
  }
}
