import { z } from "zod";
import { AuthError, authenticated } from "@/domain/auth";
import { tick } from "@/domain/commerce/orders";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = (await context.params).id;
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 400 });
  const read = () => authenticated(request, (db, owner) => tick(db, owner, id));
  try {
    const first = await read();
    const encoder = new TextEncoder();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    function stop() {
      stopped = true;
      clearTimeout(timer);
      request.signal.removeEventListener("abort", stop);
    }
    const stream = new ReadableStream({
      cancel: stop,
      start(controller) {
        request.signal.addEventListener("abort", stop, { once: true });
        let previous = "";
        function push(order: typeof first) {
          if (stopped) return;
          if (order.status !== previous) {
            controller.enqueue(encoder.encode("event: order\ndata: " + JSON.stringify(order) + "\n\n"));
            previous = order.status;
          } else {
            controller.enqueue(encoder.encode(": live\n\n"));
          }
          if (["DELIVERED","CANCELLED"].includes(previous)) {
            stop();
            controller.close();
            return;
          }
          // Release the connection between ticks and re-check ownership each time.
          timer = setTimeout(async () => {
            try { push(await read()); }
            catch { if (!stopped) { stop(); controller.close(); } }
          }, 1500);
        }
        push(first);
      },
    });
    return new Response(stream, { headers: {
      "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no",
    } });
  } catch (error) {
    return new Response(null, { status: error instanceof AuthError ? error.status : 500 });
  }
}
