import { register, signupInput } from "@/domain/auth";
import { body, respond } from "../../respond";

export function POST(request: Request) {
  return respond(async () => {
    const { email, password, ...profile } = signupInput.parse(await body(request));
    return register(profile, { email, password });
  }, 201);
}
