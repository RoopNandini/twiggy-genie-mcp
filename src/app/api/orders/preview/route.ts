import { authenticated } from "@/domain/auth";
import { preview } from "@/domain/commerce/cart";
import { respond } from "../../respond";

export function POST(request: Request) {
  return respond(() => authenticated(request, preview));
}
