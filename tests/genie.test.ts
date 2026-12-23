import test from "node:test";
import assert from "node:assert/strict";
import { interpret, parseSearch } from "../src/genie/search";

test("maximum spend is an inclusive rupee limit independent of delivery time", () => {
  assert.equal(parseSearch("Show me dosas, maximum spend 300 rupees").max_price, 300);
  assert.equal(parseSearch("max budget of Rs. 1,200").max_price, 1200);
  assert.equal(parseSearch("maximum 30 minutes").max_price, undefined);
  assert.equal(parseSearch("under 300").max_price, 299);
});

test("refining a search preserves exclusions and separates minutes from money", () => {
  const first = parseSearch("two dosas without egg within 30 minutes");
  assert.equal(first.max_price, undefined);
  const next = parseSearch("under ₹1,000", {}, first);
  assert.equal(next.quantity, 2);
  assert.equal(next.max_price, 999);
  assert.equal(next.max_eta, 30);
  assert.equal(next.dish, "dosa");
  assert.deepEqual(next.avoid, ["egg"]);
});

test("model output can suggest search filters but cannot request a tool", async t => {
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  process.env.GENIE_MODEL_URL = "https://example.invalid/chat";
  process.env.GENIE_MODEL = "test";
  let content = '{"dish":"dosa"}';
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ choices: [{ message: { content } }] }));
  assert.deepEqual(await interpret("breakfast"), { dish: "dosa" });
  content = '{"dish":"dosa","tool":"place_order"}';
  assert.deepEqual(await interpret("breakfast"), {});
  content = "invalid";
  assert.deepEqual(await interpret("breakfast"), {});
});
