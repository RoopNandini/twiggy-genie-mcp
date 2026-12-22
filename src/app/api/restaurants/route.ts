import { authenticated } from "@/domain/auth";
import { catalog, filters } from "@/domain/commerce/catalog";
import { respond } from "../respond";

export function GET(request: Request) {
  return respond(() => authenticated(request, (db, owner) =>
    catalog(db, owner, filters.parse(Object.fromEntries(new URL(request.url).searchParams)))));
}
