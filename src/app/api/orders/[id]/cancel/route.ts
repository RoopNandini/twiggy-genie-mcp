import { z } from "zod";
import { authenticated, AuthError } from "@/domain/auth";
import { tick } from "@/domain/commerce/orders";
import { respond } from "../../../respond";

export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const order = await authenticated(request, async (db, owner) =>
      tick(db, owner, z.uuid().parse((await context.params).id), true));
    if (order.status !== "CANCELLED") throw new AuthError(409, "Preparation has started");
    return order;
  });
}
