import { login, loginInput } from "@/domain/auth";
import { body, respond } from "../../respond";

export function POST(request: Request) {
  return respond(async () => login(loginInput.parse(await body(request))));
}
