import { preferences, register } from "@/domain/auth";
import { body, respond } from "../../respond";

export function POST(request: Request) {
  return respond(async () => {
    const { budget, ...profile } = preferences.parse(await body(request));
    return register({ ...profile, address: "", default_budget: budget });
  });
}
