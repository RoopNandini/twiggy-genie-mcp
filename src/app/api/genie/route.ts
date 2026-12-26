import { hinglish } from "@/genie/hinglish";
import { AuthError, authenticated, authorize } from "@/domain/auth";
import { viewCart } from "@/domain/commerce/cart";
import { account, input, turn } from "@/genie/agent";
import { semanticIntent } from "@/genie/semantic";
import { interpret, parseSearch, type Hint } from "@/genie/search";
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
          const normalized = hinglish(data.message);
          const local = parseSearch(normalized.text);
          const canSuggest = !normalized.translated && !local.dish && !local.cuisine && !local.restaurant && !local.mode &&
            !local.exclude?.length && !local.avoid.length && !local.indian &&
            !/\b(yes|no|track|cancel|add|remove|set|make|review|checkout|clear|preview|order|reorder|replace|cart|place|first|second|third|fourth|usual|allerg\w*|d\d{4})\b/i.test(data.message);
          // Resolve paraphrases before taking a database lock. Only read-only
          // intent labels cross this boundary, never cart or checkout instructions.
          const intent = canSuggest ? await semanticIntent(normalized.text) : undefined;
          const hint: Hint = !intent ? (canSuggest ? await interpret(data.message) : {}) :
            intent === "price" || intent === "time" || intent === "rating" ?
              { mode: "select", priority: intent } : { mode: intent };
          const reply = await run((db, owner) => turn(db, owner, data, hint, trace => send({ type: "tool", trace })));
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
