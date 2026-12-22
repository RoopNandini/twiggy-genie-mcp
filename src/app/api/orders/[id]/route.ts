import { z } from "zod";
import { authenticated } from "@/domain/auth";
import { tick } from "@/domain/commerce/orders";
import { respond } from "../../respond";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return respond(() => authenticated(request, async (db, owner) =>
    tick(db, owner, z.uuid().parse((await context.params).id))));
}
