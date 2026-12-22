import { authenticated } from "@/domain/auth";
import { reconfirm } from "@/domain/commerce/cart";
import { body, respond } from "../../respond";

export function POST(request: Request) {
  return respond(() => authenticated(request, async (db, owner) =>
    reconfirm(db, owner, await body(request))));
}
