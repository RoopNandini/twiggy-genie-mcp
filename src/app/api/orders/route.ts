import { authenticated } from "@/domain/auth";
import { checkout } from "@/domain/commerce/cart";
import { body, respond } from "../respond";

export function POST(request: Request) {
  return respond(() => authenticated(request, async (db, owner) => checkout(db, owner, await body(request))), 201);
}
