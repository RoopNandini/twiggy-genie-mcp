import { z } from "zod";
import { authenticated } from "@/domain/auth";
import { changeCart, viewCart } from "@/domain/commerce/cart";
import { body, respond } from "../respond";

const line = z.strictObject({ dish_id: z.string().regex(/^D\d{4}$/), quantity: z.int().min(0).max(99) });

export function GET(request: Request) {
  return respond(() => authenticated(request, viewCart));
}

function edit(request: Request, mode: "add" | "set") {
  return respond(() => authenticated(request, async (db, owner) => {
    const { dish_id, quantity } = line.parse(await body(request));
    if (mode === "add") line.shape.quantity.positive().parse(quantity);
    return changeCart(db, owner, mode, dish_id, quantity);
  }));
}

export function POST(request: Request) { return edit(request, "add"); }
export function PUT(request: Request) { return edit(request, "set"); }
export function DELETE(request: Request) {
  return respond(() => authenticated(request, (db, owner) => changeCart(db, owner, "clear")));
}
