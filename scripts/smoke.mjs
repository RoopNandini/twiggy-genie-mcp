import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = new URL(process.env.TWIGGY_URL || "http://localhost:3000");
if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(base.hostname))) {
  throw Error("Use HTTPS for remote verification");
}
async function check(path, init={}, status=200) {
  const res = await fetch(new URL(path,base),{...init,redirect:"error",signal:AbortSignal.timeout(90000)});
  assert.equal(res.status,status,path+" returned "+res.status);
  console.log(path,status);
  return res;
}
assert.equal((await (await check("/api/health")).json()).ready,true);
assert.match(await (await check("/genie")).text(),/Explore by dish/);
await check("/mcp",{method:"POST"},401);
const {token} = await (await check("/api/eval/token",{
  method:"POST",headers:{"Content-Type":"application/json"},
  body:JSON.stringify({city:"Bengaluru",diet:"veg",allergens:[],budget:500})
})).json();
assert.ok(typeof token==="string" && token.length>0);
const client = new Client({name:"twiggy-smoke",version:"1.0.0"});
try {
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp",base),{
    requestInit:{headers:{Authorization:"Bearer "+token},redirect:"error"}
  }));
  const {tools}=await client.listTools();
  assert.deepEqual(tools.map(t=>t.name).sort(),["search_restaurants","get_menu","add_to_cart","view_cart",
    "preview_order","place_order","track_order","cancel_order"].sort());
  const menu=await client.callTool({name:"get_menu",arguments:{restaurant_id:"R001"}});
  assert.ok(menu.structuredContent?.dishes?.some(d=>d.id==="D0001"));
  console.log("Authenticated MCP discovery and menu passed");
} finally {
  await client.close();
}
