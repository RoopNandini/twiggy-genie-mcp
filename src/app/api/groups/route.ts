import { authenticated } from "@/domain/auth";
import { groupAction } from "@/domain/commerce/groups";
import { body, respond } from "../respond";

export function POST(request:Request) {
  return respond(() => authenticated(request,async (db,owner) => groupAction(db,owner,await body(request))));
}
