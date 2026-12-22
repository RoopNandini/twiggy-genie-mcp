import { authenticated } from "@/domain/auth";
import { checkout } from "@/domain/commerce/cart";
import { respond } from "../respond";

export function POST(request: Request) {
  return respond(() => authenticated(request, checkout), 201);
}
