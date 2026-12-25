import type { Event, Order, Profile } from "@/genie/types";

export const initial: Profile = { city: "Bengaluru", diet: "veg", allergens: [], address: "", default_budget: 500 };
export const cities = ["Bengaluru","Mumbai","Delhi","Hyderabad","Pune","Chennai"];
export const diets = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };

export async function api(path: string, token: string, data?: object, signal?: AbortSignal) {
  const res = await fetch("/api/" + path, {
    method: data ? path === "profile" ? "PUT" : "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    body: data && JSON.stringify(data), signal, cache: "no-store",
  });
  if (path === "groups" && res.status >= 403 && res.status < 500) throw new Error((await res.json()).error);
  if (!res.ok) throw new Error(res.status === 401 ? "Session expired. Start a new session in preferences." :
    res.status === 400 ? "Check the values and try again." : "Can’t reach Twiggy. Check the local server and database.");
  return res;
}

export async function guest() {
  const { city, diet, default_budget: budget, allergens } = initial;
  return (await (await api("eval/token", "", { city, diet, budget, allergens })).json()).token as string;
}

export async function chat(token: string, message: string, reply_to: string | undefined, receive: (event: Event) => void) {
  const res = await api("genie", token, { message, reply_to });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  let complete = false;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const lines = (pending + value).split("\n");
    pending = lines.pop()!;
    for (const line of lines) {
      const event: Event = JSON.parse(line);
      if (event.type === "done" || event.type === "error") complete = true;
      receive(event);
    }
  }
  if (!complete) throw new Error("Connection interrupted. Review the cart before trying again.");
}

// fetch allows the bearer header to stay out of the EventSource URL.
export async function follow(token: string, id: string, signal: AbortSignal, receive: (order: Order) => void) {
  const stream = await api("genie/" + id + "/events", token, undefined, signal);
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) throw new Error("Order stream ended");
    const events = (buffer + value).split("\n\n");
    buffer = events.pop()!;
    for (const event of events) {
      const data = event.split("\n").find(line => line.startsWith("data: "));
      if (data) {
        const order: Order = JSON.parse(data.slice(6));
        receive(order);
        if (["CANCELLED","DELIVERED"].includes(order.status)) return;
      }
    }
  }
}
