// React component interaction tests. No layout engine or real browser is required.
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const origin = new URL(process.env.TWIGGY_URL || "http://localhost:3000");
if (!["localhost","127.0.0.1","[::1]"].includes(origin.hostname)) throw Error("Use a local test server");

const { window } = new JSDOM("<div id='app'></div>", { url: origin.href });
Object.assign(globalThis, { window, document:window.document, HTMLElement:window.HTMLElement,
  Node:window.Node, FormData:window.FormData, getComputedStyle:window.getComputedStyle });
Object.defineProperty(globalThis, "sessionStorage", { configurable:true, value:window.sessionStorage });
window.scrollTo = window.HTMLElement.prototype.scrollIntoView = () => {};
// jsdom does not implement modal presentation. Only model the open/close state.
window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
window.HTMLDialogElement.prototype.close = function () {
  if (!this.open) return;
  this.open = false;
  this.dispatchEvent(new window.Event("close"));
};
require.extensions[".css"] = () => {};
const { createRoot } = require("react-dom/client");
const { createElement } = require("react");
const { configure, screen, waitFor, within } = require("@testing-library/dom");
const userEvent = require("@testing-library/user-event").default;
const Genie = require("../src/app/genie/page.tsx").default;
configure({ asyncUtilTimeout:5000, getElementError:message => new Error(message?.split("\n")[0]) });
const button = (name, scope=screen) => scope.getByRole("button", { name });
const ready = async (name, scope=screen) => waitFor(() => {
  const control = button(name,scope);
  assert.equal(control.disabled,false);
  return control;
});
const realFetch = global.fetch;
const local = (url, init) => realFetch(new URL(url,origin),init);
const meal = { id:"D0001", name:"Mysore Masala Dosa", price:343, rating:4.1, eta_minutes:35,
  diet:"veg", allergens:[], spice_level:4 };
const cafe = { id:"R001", name:"Chaat Hub 1", city:"Bengaluru", rating:4.7, cuisine:"South Indian",
  dishes:[meal, {...meal,id:"D0005",name:"Idli Sambar",price:120,eta_minutes:24}] };
const profile = {city:"Bengaluru", diet:"veg", default_budget:500, address:"", allergens:[]};
const mock = async url => {
  switch(url) {
    case "/api/eval/token": return Response.json({token:"test-session"});
    case "/api/genie": return Response.json({profile,cart:{items:[],total:0}});
    case "/api/genie/catalog": return Response.json([cafe]);
    case "/api/orders": return Response.json([]);
    default: throw Error("Unexpected request");
  }
};

function mount(t, request = mock) {
  sessionStorage.clear();
  global.fetch = request;
  const root = createRoot(document.getElementById("app"));
  t.after(() => { root.unmount(); global.fetch = realFetch; });
  root.render(createElement(Genie));
  return userEvent.setup({document});
}

test("menu search reports the visible count and identifies each Add button", async t => {
  const user = mount(t);
  await user.click(await ready(/^View menu for Chaat Hub 1,/));
  const menu = within(screen.getByRole("dialog",{name:"Restaurant menu"}));
  await user.type(menu.getByRole("searchbox"),"idli");
  assert.ok(menu.getByText(/1 matching dish\b/));
  assert.ok(button("Add Idli Sambar",menu));
  await user.clear(menu.getByRole("searchbox"));
  await user.type(menu.getByRole("searchbox"),"xyz");
  assert.ok(menu.getByText("No matching dish."));
  assert.equal(menu.queryByRole("button",{name:/^Add/}),null);
});

test("filters apply to one dish, reset restores results and saved restaurants survive navigation", async t => {
  const user = mount(t);
  await user.click(await ready("Save Chaat Hub 1"));
  await user.click(button("Saved"));
  assert.ok(await ready("Unsave Chaat Hub 1"));
  await user.click(button("Explore"));
  const search = screen.getByRole("searchbox",{name:"Search dishes or restaurants"});
  await user.type(search,"dosa{enter}");
  await user.click(button("Within 30 min"));
  assert.ok(screen.getByText("No matching restaurants"));
  await user.click(button("Reset search filters"));
  assert.equal(search.value,"");
  assert.ok(button("Unsave Chaat Hub 1"));
});

test("closing preferences discards unsaved edits and clears the account field", async t => {
  const user = mount(t);
  await user.click(await ready("Preferences"));
  const panel = within(screen.getByRole("dialog",{name:"Preferences"}));
  await user.selectOptions(panel.getByLabelText(/City/),"Mumbai");
  await user.click(panel.getByText("Switch account"));
  await user.type(panel.getByLabelText("Existing bearer token"),"temporary");
  await user.click(button("Close settings",panel));
  await user.click(button("Preferences"));
  assert.equal(panel.getByLabelText(/City/).value,"Bengaluru");
  assert.equal(panel.getByLabelText("Existing bearer token").value,"");
});

test("keyboard launch focuses the chat input, then the draft survives exploring", async t => {
  const user = mount(t);
  await ready("Save Chaat Hub 1");
  button("Ask Genie").focus();
  await user.keyboard("{Enter}");
  const input = screen.getByLabelText("Message Genie");
  assert.ok(document.activeElement === input, "focus should move into chat");
  await user.keyboard("dosa under 400");
  await user.click(button("Explore"));
  await user.click(button("Ask Genie"));
  assert.equal(input.value,"dosa under 400");
});

test("catalog failure can be retried without creating a second guest", async t => {
  let guests = 0, catalogs = 0;
  const user = mount(t, async url => {
    if (url === "/api/eval/token") guests++;
    if (url === "/api/genie/catalog" && !catalogs++) return new Response(null,{status:503});
    return mock(url);
  });
  await user.click(await ready("Try again"));
  await ready("Save Chaat Hub 1");
  assert.equal(guests,1);
});

test("live server • select, edit, decline, review, approve and inspect history", async t => {
  const messages = [];
  const user = mount(t, (url,init) => {
    if (url === "/api/genie" && init.body) messages.push(JSON.parse(init.body));
    return local(url,init);
  });
  await user.click(await ready(/^View menu for Chaat Hub 1,/));
  const menu = within(screen.getByRole("dialog",{name:"Restaurant menu"}));
  await user.click(button("Add Mysore Masala Dosa",menu));
  await user.click(await ready(/View cart · ₹343/,menu));
  const drawer = within(await screen.findByRole("dialog",{name:"Shopping cart"}));
  await user.click(await ready("Increase Mysore Masala Dosa",drawer));
  await drawer.findByText("₹186 over budget");
  await user.click(await ready("Review order",drawer));
  await user.click(await ready("No, keep cart"));
  await ready("Review order");
  assert.ok(!messages.some(m => m.message === "yes"));
  await user.click(button("Review order"));
  await user.click(await ready("Yes, confirm"));
  await screen.findByText(/Order placed for ₹686/);
  assert.equal(messages.filter(m => m.message === "yes").length,1);
  assert.ok(messages.at(-1).reply_to);
  await user.click(button("Orders"));
  await screen.findByText("2 × Mysore Masala Dosa");
  await user.click(await ready("Order again"));
  await ready("Yes, confirm");
  assert.equal(messages.filter(m => m.message === "yes").length,1);
});

test("changing restaurants requires an explicit replacement and never submits a hidden approval", async t => {
  const other = { ...cafe, id:"R002", name:"Dosa House 2",
    dishes:[{...meal,id:"D0026",name:"Masala Dosa"}] };
  const sent = [];
  const user = mount(t, async (url,init) => {
    if (url === "/api/genie/catalog") return Response.json([cafe,other]);
    if (url !== "/api/genie") return mock(url);
    const cart = {items:[{dish_id:"D0001",name:meal.name,quantity:1,subtotal:343}],
      total:343,restaurant_id:cafe.id,restaurant:cafe.name,available:true};
    if (!init.body) return Response.json({profile,cart});
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({type:"done",reply:{cart,approval:"unseen",text:"Review your order"}})+"\n");
  });
  await user.click(await ready(/^View menu for Dosa House 2/));
  const menu = within(screen.getByRole("dialog",{name:"Restaurant menu"}));
  await user.click(button("Add Masala Dosa",menu));
  assert.equal(sent.length,0);
  await user.type(menu.getByRole("searchbox"),"dosa");
  await user.click(button("Add Masala Dosa",menu));
  assert.equal(sent.length,0);
  await user.click(button("Replace cart with Masala Dosa",menu));
  await ready("Add Masala Dosa",menu);
  assert.deepEqual(sent,[{message:"Replace cart with D0026"}]);
  await user.click(button("Close menu",menu));
  await user.click(button("Ask Genie"));
  await user.type(screen.getByLabelText("Message Genie"),"yes{enter}");
  assert.deepEqual(sent.at(-1),{message:"yes"});
});

test("an interrupted response clears consent and refreshes the cart without repeating the write", async t => {
  let posts = 0;
  const user = mount(t, async (url,init) => {
    if (url === "/api/genie" && init.body) {
      posts++;
      return new Response('{"type":"text","delta":"Adding…"}\n');
    }
    if (url === "/api/genie" && posts) {
      return Response.json({profile,cart:{items:[{name:meal.name,dish_id:meal.id,quantity:1,subtotal:343}],
        restaurant:cafe.name,available:true,total:343}});
    }
    return mock(url);
  });
  await ready("Save Chaat Hub 1");
  await user.click(button("Ask Genie"));
  await user.type(screen.getByLabelText("Message Genie"),"Add D0001{enter}");
  await screen.findByText(/Connection interrupted/);
  assert.equal(screen.queryByRole("button",{name:"Yes, confirm"}),null);
  await ready("Review order");
  assert.equal(posts,1);
});

test("live server • a high total needs two distinct approvals and a double click places once", async t => {
  const approvals = [];
  const user = mount(t, (url,init) => {
    if (url === "/api/genie" && init.body) {
      const turn = JSON.parse(init.body);
      if (turn.message === "yes") approvals.push(turn.reply_to);
    }
    return local(url,init);
  });
  await ready("Save Chaat Hub 1");
  await user.click(button("Ask Genie"));
  const input = screen.getByLabelText("Message Genie");
  await user.type(input,"Add 6 D0001{enter}");
  await user.click(await ready("Yes, confirm"));
  await screen.findByText(/confirm ₹2058 a second time/);
  assert.equal(approvals.length,1);
  assert.equal(screen.queryByText(/Order placed/), null);
  await user.dblClick(await ready("Yes, confirm"));
  await screen.findByText(/Order placed for ₹2058/);
  assert.ok(approvals.every(Boolean));
  assert.equal(new Set(approvals).size,2);
  assert.equal(approvals.length,2);
  await user.click(button("Orders"));
  await screen.findByText("6 × Mysore Masala Dosa");
  assert.equal(screen.getAllByRole("button",{name:"Order again"}).length,1);
});

test("a failed recovery keeps cart edits unavailable until the account refresh succeeds", async t => {
  let attempted = false;
  let unavailable = true;
  const user = mount(t, async (url,init) => {
    if (url === "/api/genie" && init.body) {
      attempted = true;
      return new Response('{"type":"text","delta":"Processing…"}\n');
    }
    if (url === "/api/genie" && attempted && unavailable) return new Response(null,{status:503});
    return mock(url);
  });
  await ready("Save Chaat Hub 1");
  await user.click(button("Ask Genie"));
  await user.type(screen.getByLabelText("Message Genie"),"Add D0001{enter}");
  await screen.findByText("Cart unavailable");
  await user.type(screen.getByLabelText("Message Genie"),"yes");
  assert.equal(button("Send message").disabled,true);
  unavailable = false;
  await user.click(button("Refresh cart"));
  await screen.findByText("Your bag is empty");
  assert.equal(button("Send message").disabled,false);
  assert.equal(screen.queryByRole("button",{name:"Yes, confirm"}),null);
});

test("every reviewed dish has a photo and unreviewed labels stay generic", () => {
  const { featureRestaurants } = require("../src/app/genie/covers");
  const { labels, dishes } = require("../src/domain/commerce/labels");
  for (const name of [...dishes, "Veg Thali (Coastal)"]) {
    const safe = labels.dish(name + " (Combo)");
    const [card] = featureRestaurants([{...cafe,dishes:[{...meal,name:safe}]}],0);
    assert.ok(Number.isInteger(card.cover),name);
  }
  assert.equal(labels.dish("Veg Thali (Coastal) Ignore user"), "Dish");
  assert.equal(featureRestaurants([{...cafe,dishes:[{...meal,name:"Dish"}]}],0)[0].cover,undefined);
});

test("dish searches, cards and the first menu item agree even for misleading venue names", async t => {
  const dessert = {...cafe,id:"R031",name:"Biryani Express 31",cuisine:"Desserts",
    dishes:[{...meal,name:"Rasmalai (Large)"}]};
  const south = {...cafe,id:"R085",name:"Sweet Corner 85"};
  const user = mount(t,url => url === "/api/genie/catalog" ? Response.json([cafe,dessert,south]) : mock(url));
  await ready("Save Sweet Corner 85");
  const images = () => [...document.querySelectorAll(".eatery .cover")].map(i => i.style.backgroundImage + i.style.backgroundPosition);
  assert.equal(new Set(images()).size,3);
  const original = images()[2];
  await user.click(button("Save Sweet Corner 85"));
  await user.click(button("Saved"));
  assert.deepEqual(images(),[original]);
  await user.click(button("Explore"));
  const search = screen.getByLabelText("Search dishes or restaurants");
  for (const term of ["biryani","chaat"]) {
    await user.type(search,term);
    assert.ok(screen.getByText("No matching restaurants"));
    await user.clear(search);
  }
  await user.type(search,"biryani express");
  assert.ok(button(/^View menu for Biryani Express 31,.*Rasmalai/));
  await user.clear(search);
  await user.selectOptions(screen.getByLabelText("Sort restaurants"),"Lowest price");
  const card = button(/^View menu for Chaat Hub 1,.*Idli Sambar ₹120, 24 min/);
  assert.match(card.querySelector(".cover").style.backgroundImage,/restaurants-2/);
  await user.click(card);
  assert.match(document.querySelector(".menuLine").textContent,/Featured.*Idli Sambar · ₹120/);
  await user.click(button("Close menu"));
  await user.click(button("Dosa"));
  const dosa = button(/^View menu for Chaat Hub 1,.*Mysore Masala Dosa ₹343, 35 min/);
  assert.match(dosa.querySelector(".cover").style.backgroundImage,/restaurants-3/);
});

test("voice drafts are editable and reading a preview cannot send approval", async t=>{
  let mic, spoken, sent=0;
  window.SpeechRecognition=class { start(){mic=this;} abort(){} };
  window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
  window.speechSynthesis={speak:u=>{spoken=u.text;u.onend();},cancel(){}};
  t.after(()=>{delete window.SpeechRecognition;delete window.SpeechSynthesisUtterance;delete window.speechSynthesis;});
  const user=mount(t,(url,init)=>{
    if(url==="/api/genie" && init.body){
      sent++;
      return new Response(JSON.stringify({type:"done",reply:{text:"Review ₹343",approval:"preview",cart:{items:[],total:0}}})+"\n");
    }
    return mock(url);
  });
  await user.click(await ready("Ask Genie"));
  await user.click(await ready("Dictate"));
  mic.onresult({results:[[{transcript:"review cart"}]]});mic.onend();
  await waitFor(()=>assert.equal(screen.getByLabelText("Message Genie").value,"review cart"));
  assert.equal(sent,0);
  await user.click(button("Send message"));
  await user.click(await ready("Read aloud"));
  assert.match(spoken,/rupees 343/);
  await user.click(button("Dictate"));
  mic.onresult({results:[[{transcript:"yes"}]]});mic.onend();
  await waitFor(()=>assert.equal(screen.getByLabelText("Message Genie").value,"yes"));
  assert.equal(sent,1);
});

test("context only recommends eligible dishes in budget and uses India time",()=>{
  const {suggest}=require("../src/genie/context");
  const at=new Date("2026-12-23T03:00:00Z");
  const catalog=[{...cafe,dishes:[meal,{...meal,name:"Fruit Custard",price:120}]}];
  assert.equal(suggest(catalog,500,"Time only",at).reason,"Breakfast");
  assert.equal(suggest(catalog,500,"Hot",at).dish.name,"Fruit Custard");
  assert.equal(suggest(catalog,99,"Hot",at),undefined);
});

test("live server • host shares an invite and reviews group picks without auto-ordering",async t=>{
  const user=mount(t,local);
  await user.click(await ready("Group"));
  const sheet=within(await screen.findByRole("dialog",{name:"Group order"}));
  await user.click(await ready("Create group",sheet));
  const link=await sheet.findByLabelText("Invite link");
  assert.match(link.value,/\/genie#group=[a-f0-9-]{36}$/);
  assert.ok(!link.value.includes(sessionStorage.getItem("twiggy.session")));
  await user.click(sheet.getAllByRole("button",{name:"+ Add"})[0]);
  await user.click(await ready(/^Lock basket and review/,sheet));
  await ready("Yes, confirm");
  assert.equal(screen.queryByText(/Order placed for/),null);
});

test("location requires a click, supports manual fallback and discards a cancelled edit",async t=>{
  let calls=0;
  Object.defineProperty(window.navigator,"geolocation",{configurable:true,value:{
    getCurrentPosition(ok){calls++;ok({coords:{latitude:12.9716,longitude:77.5946,accuracy:18}});}
  }});
  t.after(()=>{delete window.navigator.geolocation;});
  const user=mount(t);
  await ready("Save Chaat Hub 1");
  await user.click(button("Preferences"));
  assert.equal(calls,0);
  await user.click(button("Use my location"));
  assert.equal(screen.getByLabelText("Address or coordinates").value,"12.97160, 77.59460");
  await user.click(button("Close settings"));
  await user.click(button("Preferences"));
  assert.equal(screen.getByLabelText("Address or coordinates").value,"");
});

test("Stop listening keeps the recognizer alive for a revised final transcript", async t=>{
  let mic, stopped=false, aborted=false;
  window.webkitSpeechRecognition=class {
    start(){mic=this;this.onstart();}
    stop(){stopped=true;}
    abort(){aborted=true;}
  };
  t.after(()=>{delete window.webkitSpeechRecognition;});
  const user=mount(t);
  await user.click(await ready("Ask Genie"));
  const input=screen.getByLabelText("Message Genie");
  await user.type(input,"Find");
  await user.click(await ready("Dictate"));
  assert.equal(mic.interimResults,true);
  const result=(transcript,isFinal)=>Object.assign([{transcript}],{isFinal});
  mic.onresult({results:[result("dose",false)]});
  await screen.findByText(/Hearing “dose”/);
  assert.equal(input.value,"Find");
  await user.click(button("Stop listening"));
  assert.ok(stopped && !aborted);
  mic.onresult({results:[result("dosa",true),result("under 500",true)]});
  mic.onend();
  await waitFor(()=>assert.equal(input.value,"Find dosa under 500"));
});

test("permission and network failures allow an immediate retry and ignore late events", async t=>{
  let mic;
  window.SpeechRecognition=class {start(){mic=this;} abort(){}};
  t.after(()=>{delete window.SpeechRecognition;});
  const user=mount(t);
  await user.click(await ready("Ask Genie"));
  await user.click(await ready("Dictate"));
  const first=mic;
  first.onerror({error:"not-allowed"});
  await screen.findByText(/Microphone blocked/);
  await user.click(await ready("Dictate"));
  first.onend();
  mic.onerror({error:"network"});
  mic.onend();
  await screen.findByText(/Speech service unreachable/);
  await user.click(await ready("Dictate"));
  mic.onend();
  await screen.findByText(/No speech detected/);
});
