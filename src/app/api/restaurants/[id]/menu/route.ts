import { authenticated } from "@/domain/auth";
import { catalog } from "@/domain/commerce/catalog";
import { respond } from "../../../respond";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return respond(() => authenticated(request, async (db, owner) =>
    (await catalog(db, owner, {}, (await context.params).id))[0]));
}
