// Run against a local, seeded Next.js server with npm run test:mcp.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = new URL(process.env.TWIGGY_URL ?? "http://localhost:3000");
if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) throw new Error("Use a local test server");
const endpoint = new URL("/mcp", base);
const tools = ["search_restaurants", "get_menu", "add_to_cart", "view_cart",
  "preview_order", "place_order", "track_order", "cancel_order"];

async function issue() {
  const response = await fetch(new URL("/api/eval/token", base), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ city: "Bengaluru", diet: "veg", allergens: ["tree_nut"], budget: 500 }),
  });
  assert.equal(response.status, 200);
  const { token } = await response.json();
  assert.ok(token);
  return token;
}

async function connect(t) {
  const token = await issue();
  const client = new Client({ name: "twiggy-tests", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(endpoint, {
    requestInit: { headers: { Authorization: "Bearer " + token } },
  }));
  return async (name, args = {}, error = false) => {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(!!result.isError, error, name + " returned an unexpected result");
    if (!error) {
      assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
      return result.structuredContent;
    }
  };
}

test("each HTTP request checks its bearer token and browser origin", async () => {
  const token = await issue();
  const rpc = async (auth, origin, method = "POST") => {
    const response = await fetch(endpoint, {
      method, headers: {
        Accept: "application/json, text/event-stream", "Content-Type": "application/json",
        ...(auth && { Authorization: "Bearer " + auth }), ...(origin && { Origin: origin }),
      },
      body: method === "POST" ? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) : undefined,
    });
    await response.text();
    return response.status;
  };
  assert.equal(await rpc(token), 200);
  assert.equal(await rpc(), 401);
  assert.equal(await rpc("x".repeat(43)), 401);
  assert.equal(await rpc(token, "https://untrusted.invalid"), 403);
  assert.equal(await rpc(null, null, "GET"), 401);
  assert.equal(await rpc(token, null, "GET"), 405);
  assert.equal(await rpc(token, null, "DELETE"), 405);
});

test("MCP Inspector CLI discovers eight strict tools and reads a fresh cart", async () => {
  const token = await issue();
  function inspect(...args) {
    const result = spawnSync("mcp-inspector", [
      "--cli", endpoint.href, "--transport", "http", "--format", "json",
      "--header", "Authorization: Bearer " + token, ...args,
    ], { encoding: "utf8", timeout: 30000 });
    assert.equal(result.status, 0, result.stderr.replaceAll(token, "[redacted]"));
    return JSON.parse(result.stdout).result;
  }
  const list = inspect("--method", "tools/list", "--strict").tools;
  assert.deepEqual(list.map(t => t.name).sort(), [...tools].sort());
  for (const tool of list) assert.equal(tool.inputSchema.additionalProperties, false);
  const cart = inspect("--method", "tools/call", "--tool-name", "view_cart");
  assert.equal(cart.structuredContent.total, 0);
});

test("all eight tools enforce profile constraints, owner isolation and single use", async t => {
  const [a, b] = await Promise.all([connect(t), connect(t)]);
  const search = await a("search_restaurants", { cuisine: "South Indian", max_price: 350, min_rating: 4 });
  assert.ok(search.restaurants.some(r => r.restaurant_id === "R001"));
  const menu = await a("get_menu", { restaurant_id: "R001" });
  assert.ok(menu.dishes.some(d => d.dish_id === "D0001"));
  assert.ok(!menu.dishes.some(d => ["D0002", "D0003"].includes(d.dish_id)));
  await a("view_cart", { user_id: randomUUID() }, true);
  await a("search_restaurants", { max_price: "350" }, true);
  const line = { dish_id: "D0001", quantity: 1 };
  await a("add_to_cart", { ...line, quantity: 0 }, true);
  await a("add_to_cart", { dish_id: "D0003" }, true);
  await a("add_to_cart", { ...line, restaurant_id: "R002" }, true);
  assert.equal((await a("view_cart")).total, 0);
  assert.equal((await a("add_to_cart", line)).total, 343);
  assert.equal((await b("view_cart")).total, 0);
  await b("add_to_cart", line);
  const { confirmation_id } = await a("preview_order");
  assert.ok(confirmation_id);
  await a("place_order", {}, true);
  await a("place_order", { confirmation_id: randomUUID() }, true);
  await b("place_order", { confirmation_id }, true);
  const { order_id } = await a("place_order", { confirmation_id });
  assert.ok(order_id);
  await a("place_order", { confirmation_id }, true);
  await b("track_order", { order_id }, true);
  await b("cancel_order", { order_id }, true);
  assert.equal((await a("track_order", { order_id })).total, 343);
  assert.equal((await a("cancel_order", { order_id })).status, "CANCELLED");
});

test("a changed cart and a missing or incorrect second approval block checkout", async t => {
  const call = await connect(t);
  await call("add_to_cart", { dish_id: "D0001" });
  const stale = await call("preview_order");
  await call("add_to_cart", { dish_id: "D0001", quantity: 5 });
  await call("place_order", { confirmation_id: stale.confirmation_id }, true);
  const { confirmation_id, requires_reconfirmation, total } = await call("preview_order");
  assert.equal(requires_reconfirmation, true);
  assert.equal(total, 2058);
  await call("place_order", { confirmation_id }, true);
  await call("preview_order", { confirmation_id }, true);
  await call("preview_order", { confirmation_id, confirmed: true, confirmed_total: 2000 }, true);
  const approval = await call("preview_order", { confirmation_id, confirmed: true, confirmed_total: total });
  assert.equal(approval.confirmation_id, confirmation_id);
  assert.equal((await call("place_order", { confirmation_id })).total, total);
});
