"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, Check, ChevronDown, Clock3, Code2, Leaf, Loader, MapPin, Minus, Plus, ShoppingBag,
  Heart, Compass, ReceiptText, Sparkles, Sprout, Star, UserRound, X } from "lucide-react";
import type { Cart, Choice, Order, Profile, Trace } from "@/genie/types";
import { Dumpling, Food, Bag } from "./art";
import { api, chat, cities, diets, follow, guest, initial } from "./client";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces/wght-italic.css";
import { Explore, type View } from "./explore";
import { Voice } from "./voice";
import "./voice.css";
import "./genie.css";
import "./market.css";
import { GroupButton } from "./group";

type Turn = { ask: string; text: string; traces: Trace[]; choices?: Choice[]; review?: boolean };
const ideas = [
  ["South Indian", "Find dosas near me", "Show me South Indian dosas"],
  ["Quick bites", "Ready in 30 minutes", "Show quick meals within 30 minutes"],
  ["Something spicy", "Bring on the heat", "Something spicy"],
  ["Sweet treats", "Desserts under ₹250", "Desserts under ₹250"],
];
const phases = ["PLACED","ACCEPTED","PREPARING","OUT_FOR_DELIVERY","DELIVERED"];
const money = (n: number) => "₹" + n.toLocaleString("en-IN");
const messageOf = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Please retry.";
const storage = "twiggy.session";
let starting: Promise<string> | undefined;

function Log({ traces }: { traces: Trace[] }) {
  if (!traces.length) return null;
  return <details className="trace">
    <summary><Code2 size={15}/>{traces.length === 1 ? traces[0].tool : traces.length + " tool calls"} <ChevronDown size={14}/></summary>
    {traces.map((t,i) => <div key={i}><code>{t.tool} {t.input}</code><span>{t.result}</span></div>)}
  </details>;
}

function art(name: string) {
  if (/dosa|idli|paratha|vada/i.test(name)) return 0;
  if (/jamun|brownie|rasmalai|custard|chikki/i.test(name)) return 3;
  return 1;
}

export default function Genie() {
  const [view,setView] = useState<View>("Explore");
  const [profile, setProfile] = useState(initial);
  const [cart, setCart] = useState<Cart>();
  const [order, setOrder] = useState<Order>();
  const [watch, setWatch] = useState<string>();
  const [favorite, setFavorite] = useState<string>();
  const [turns,setTurns] = useState<Turn[]>([]);
  const [draft,setDraft] = useState("");
  const [token,setToken] = useState("");
  const [busy,setBusy] = useState(false);
  const [approval,setApproval] = useState<string>();
  const [error,setError] = useState("");
  const [retry,setRetry] = useState(0);
  const [mobileCart,setMobileCart] = useState(false);
  const [disconnected,setDisconnected] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const workspace = useRef<HTMLElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const hasCart = !!cart?.items.length;

  useEffect(() => {
    let active = true;
    async function load() {
      const key = sessionStorage.getItem(storage) || await (starting ??= guest());
      if (!active) return;
      sessionStorage.setItem(storage,key);
      const data = await (await api("genie", key)).json();
      if (!active) return;
      setToken(key); setProfile(data.profile); setCart(data.cart); setFavorite(data.favorite);
      setWatch(data.latest); setError("");
    }
    load().catch(e => { if (active) setError(messageOf(e)); }).finally(() => { starting = undefined; });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (!token || !watch) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    function listen() {
      follow(token, watch!, abort.signal, next => {
        if (!abort.signal.aborted) { setOrder(next); setDisconnected(false); }
      }).catch(() => {
        if (!abort.signal.aborted) { setDisconnected(true); timer = setTimeout(listen,3000); }
      });
    }
    listen();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [watch,token]);

  useEffect(() => {
    if (turns.length && view === "Genie") end.current?.scrollIntoView({ block: "nearest" });
  }, [turns,view]);

  useEffect(() => {
    if (view === "Genie") input.current?.focus({ preventScroll: true });
  }, [view]);

  function navigate(next: View) {
    setView(next); setMobileCart(false);
    if (token && cart) setError("");
    window.scrollTo(0,0);
  }

  useEffect(() => {
    if (mobileCart) drawer.current?.showModal();
    else drawer.current?.close();
  }, [mobileCart]);

  async function send(ask: string, label?: string, stay = false) {
    if (!ask.trim() || busy || !token || !cart) return;
    if (!stay) { setDraft(""); navigate("Genie"); }
    setError(""); setBusy(true);
    let turn: Turn = { ask: label ?? ask, text: "", traces: [] };
    setTurns(old => [...old,turn]);
    const current = ask.trim().toLowerCase() === "yes" && !stay ? approval : undefined;
    setApproval(undefined);
    try {
      await chat(token, ask, current, event => {
        if (event.type === "tool") {
          const traces = [...turn.traces];
          if (event.trace.result === "Running" || traces.at(-1)?.result !== "Running") traces.push(event.trace);
          else traces[traces.length-1] = event.trace;
          turn = { ...turn, traces };
        }
        if (event.type === "text") turn = { ...turn, text: turn.text + event.delta };
        if (event.type === "error") {
          turn = { ...turn, text: event.message + " Please review your cart." };
          if (stay) setError(turn.text);
        }
        if (event.type === "done") {
          const r = event.reply;
          // A preview returned behind a menu or drawer is not a visible consent prompt.
          const visible = !workspace.current?.hidden && !drawer.current?.open && !dialog.current?.open;
          const needsReview = r.approval && (!visible || (stay && (mobileCart || view !== "Genie")));
          turn = { ...turn, text: needsReview ? "Cart updated. Choose Review order to see the current total and confirm." : r.text,
            choices: r.choices, review: r.review };
          setApproval(needsReview ? undefined : r.approval); setCart(r.cart); setFavorite(r.favorite);
          if (r.order) { setOrder(r.order); setWatch(r.order.id); }
        }
        const update = turn;
        setTurns(old => [...old.slice(0,-1), update]);
      });
    } catch (e) {
      // The transaction may already have committed. Read the current state once, never replay the action.
      setApproval(undefined);
      try {
        const latest = await (await api("genie",token)).json();
        setCart(latest.cart); setFavorite(latest.favorite); setWatch(latest.latest);
      } catch {
        setCart(undefined);
        setError("Couldn’t refresh your cart. Reconnect before trying again.");
      }
      if (stay) setError(previous => previous || messageOf(e));
      setTurns(old => [...old.slice(0,-1), { ...turn,text:messageOf(e) }]);
    } finally { setBusy(false); if (!stay) input.current?.focus(); }
  }

  function session(key?: string) {
    sessionStorage.removeItem("twiggy.saved");
    sessionStorage.removeItem("twiggy.group");
    navigate("Explore");
    dialog.current?.querySelector("form")?.reset();
    if (key) sessionStorage.setItem(storage,key);
    else sessionStorage.removeItem(storage);
    setDisconnected(false); setDraft(""); setToken(""); setOrder(undefined); setWatch(undefined); setApproval(undefined);
    setCart(undefined); setFavorite(undefined); setTurns([]); setError(""); setProfile(initial);
    dialog.current?.close(); setRetry(r => r+1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const key = String(form.get("token")).trim();
    if (key) {
      try {
        await api("genie",key);
        formElement.reset();
        session(key);
      } catch { setError("That account token could not be verified."); }
      return;
    }
    form.delete("token");
    const values = { ...Object.fromEntries(form), default_budget: Number(form.get("default_budget")),
      allergens: form.getAll("allergens") };
    try {
      const saved = await (await api("profile",token,values)).json();
      setProfile(saved); setApproval(undefined); setTurns([]);
      setCart(await (await api("cart",token)).json()); setError("");
      dialog.current?.close();
    } catch (e) { setError(messageOf(e)); }
  }

  const disabled = busy || !token || !cart;
  const count = cart?.items.reduce((sum,i) => sum + i.quantity,0) ?? 0;
  const panel = (
      <aside>
        <div className="asideTitle"><ShoppingBag size={21}/>Your cart<span>{cart?.items.reduce((s,i) => s+i.quantity,0) ?? 0}</span>
          {mobileCart && <button onClick={() => setMobileCart(false)} aria-label="Close cart"><X size={20}/></button>}
        </div>
        {watch && order && <section className="tracker">
          <small>{disconnected ? "Reconnecting…" : "Order #" + order.id.slice(0,8)} · {money(order.total)}</small>
          <strong>{order.status.toLowerCase().replaceAll("_"," ")}</strong>
          {order.status !== "CANCELLED" && <div>{phases.map((phase,i) => <i key={phase} className={i <= phases.indexOf(order.status) ? "on" : ""}/>)}</div>}
          {(order.can_cancel ?? order.status === "PLACED") && <button disabled={disabled} onClick={() => send("Cancel my order")}>Cancel order</button>}
        </section>}
        {!cart ? <section className="empty"><strong>{error ? "Cart unavailable" : "Loading your cart…"}</strong>
          {error && <button className="primary" onClick={() => setRetry(n => n+1)}>Refresh cart</button>}</section> :
        hasCart ? <div className="basket"><div className="restaurant">{cart.restaurant}<button disabled={disabled} onClick={() => send("Clear cart", undefined, true)}>Clear</button></div>
          {cart.items.map(i => <div className="item" key={i.dish_id}><strong>{i.name}</strong><span>{money(i.subtotal)}</span>
            <div className="stepper">{[-1,1].map(n => <button disabled={disabled || i.quantity+n > 99} aria-label={(n>0?"Increase ":"Decrease ")+i.name} key={n} onClick={() => send("Set "+i.dish_id+" to "+(i.quantity+n), "Change "+i.name+" to "+(i.quantity+n), true)}>{n>0 ? <Plus size={13}/> : <Minus size={13}/>}</button>)}<b>{i.quantity}</b></div>
          </div>)}
          <div className="meter"><small>{cart.total > profile.default_budget ? money(cart.total - profile.default_budget) + " over budget" : money(profile.default_budget - cart.total) + " left in budget"}</small>
          <progress aria-label="Budget used" max={profile.default_budget} value={cart.total} className={cart.total > profile.default_budget ? "over" : ""}/></div>
          <div className="total">Total <b>{money(cart.total)}</b></div>
          <small><Clock3 size={14}/>{cart.available ? cart.eta_minutes + " min estimated delivery" : "Check availability and preferences"}</small>
          <button className="primary review" disabled={disabled || !cart.available} onClick={() => send("Review cart")}>Review order</button>
        </div> : <section className="empty"><Bag/><strong>Your bag is empty</strong><p>Tell Genie what you’re in the mood for to get started.</p></section>}
        {mobileCart && error && <div role="alert">{error}</div>}
        <section className="summary"><div><Leaf size={16}/>Food preferences <button disabled={busy} onClick={() => dialog.current?.showModal()}>Edit</button></div>
          <p>{diets[profile.diet]} · {money(profile.default_budget)} budget</p>
          <small>{profile.allergens.length ? "Avoiding " + profile.allergens.join(", ") : "No allergens selected"}</small>
        </section>
      </aside>
  );
  return <main className={"genie " + (view === "Genie" ? "chatting" : "browsing")}>
    <header className="topbar"><div className="bar">
      <button className="brand" onClick={() => navigate("Explore")} aria-label="Twiggy home"><span><Sprout size={25} strokeWidth={2.4}/></span>twiggy<span className="period">.</span></button>
      <div className="line"/>
      <button className="location" disabled={busy} onClick={() => dialog.current?.showModal()}><MapPin size={17}/>{profile.city}<ChevronDown size={15}/></button>
      <nav aria-label="Main navigation">
        {(["Explore","Saved","Orders"] as const).map((key,i) => {
          const Icon = [Compass,Heart,ReceiptText][i];
          return <button key={key} aria-current={view === key ? "page" : undefined} onClick={() => navigate(key)}><Icon size={17}/>{key}</button>;
        })}
        <GroupButton key={token} token={token} disabled={disabled} review={()=>{setApproval(undefined); void send("Review cart");}}/>
      </nav>
      <button aria-describedby="cartCount" className="cartBtn" onClick={() => setMobileCart(true)} aria-label="Open cart"><ShoppingBag size={18}/><span>Cart</span><b id="cartCount" aria-live="polite">{count}</b></button>
      <button className="accountBtn" disabled={busy} aria-label="Preferences" onClick={() => dialog.current?.showModal()}><UserRound size={21}/></button>
    </div></header>
    {view !== "Genie" && <>
      <Explore key={retry + JSON.stringify(profile)} token={token} profile={profile} cart={cart} order={order} view={view} favorite={favorite}
        busy={disabled} error={error} retry={() => setRetry(n => n+1)} preferences={() => dialog.current?.showModal()}
        ask={(message,label) => send(message,label)} add={(message,label) => send(message,label,true)} openCart={() => setMobileCart(true)}/>
      <button className="summon" onClick={() => navigate("Genie")}><Dumpling/>Ask Genie<Sparkles size={18}/></button>
      {order && !["CANCELLED","DELIVERED"].includes(order.status) && <button className="livePill" onClick={() => setMobileCart(true)}>
        <Clock3 size={16}/>{order.status.toLowerCase().replaceAll("_"," ")} · Track</button>}
    </>}
    <section className="workspace" ref={workspace} hidden={view !== "Genie"}>
      <section className="conversation">
        <div className="scroll">
          {!turns.length ? <div className="welcome">
            <Dumpling/>
            <h1>What are you <em>craving?</em></h1>
            <p>Try “dosa dikhao 300 ke andar” or ask in English.</p>
            <div className="ideas">{ideas.map(([title,subtitle,prompt], i) =>
              <button disabled={disabled} key={title} onClick={() => send(prompt)}><Food kind={i}/><span><strong>{title}</strong><small>{subtitle}</small></span></button>)}</div>
            {favorite && <button className="again" disabled={disabled} onClick={() => send("Show my usual")}><Star size={15}/> From your orders · {favorite}</button>}
          </div> : <div className="thread" aria-live="polite" aria-busy={busy}>{turns.map((t,i) => {
            const last = i === turns.length - 1;
            return <article key={i}>
              <div className="user">{t.ask}</div>
              <div className="assistant"><div className="avatar"><Sparkles size={18}/></div><div className="answer">
                <b>Genie</b><Log traces={t.traces}/>
                <p>{t.text || "Finding the best next step…"}</p>
                {t.choices?.map(d => {
                  const swap = hasCart && d.restaurant_id !== cart?.restaurant_id;
                  return <div className="choice" key={d.id}><Food kind={art(d.name)}/>
                    <div><strong>{d.name}</strong><small>{d.restaurant} · {d.eta_minutes} min</small>
                      <small>{money(d.price)} · {d.diet}{d.allergens.length ? " · " + d.allergens.join(", ") : ""}</small>
                    </div>
                    <button disabled={disabled || !last} onClick={() => send((swap ? "Replace cart with " : "Add ") + d.id)}>{swap ? "Replace cart" : "+ Add"}</button>
                  </div>;
                })}
                {last && !disabled && !!t.choices?.length && <div className="followups">
                  {["Compare those", "Anything cheaper?", "Something else"].map(q => <button key={q} onClick={() => send(q)}>{q}</button>)}
                </div>}
                {last && approval && <div className="actions">
                  <button className="primary" disabled={disabled} onClick={() => send("yes")}><Check size={16}/>Yes, confirm</button>
                  <button disabled={disabled} onClick={() => send("no")}>No, keep cart</button>
                </div>}
              </div></div>
            </article>;
          })}<div ref={end}/></div>}
        </div>
        <div className="bottom">
          {order && <button className="mobile mobileStatus" onClick={() => setMobileCart(true)}><Clock3 size={14}/>{order.status.toLowerCase().replaceAll("_"," ")} · View order</button>}
          {error && <div role="alert">{error} <button onClick={() => setRetry(n => n+1)}>Retry</button></div>}
          {view === "Genie" && !mobileCart && !busy && <Voice key={token} disabled={disabled} draft={draft} change={setDraft}
            reply={[turns.at(-1)?.text, ...(turns.at(-1)?.choices ?? []).map(c => c.name + " ₹" + c.price)].filter(Boolean).join(". ")}/>}
          <form className="composer" onSubmit={e => { e.preventDefault(); send(draft); }}>
            <Sparkles size={21}/><input ref={input} aria-label="Message Genie" placeholder="Ask Genie for a dish, cuisine or budget…" value={draft} maxLength={600} onChange={e => setDraft(e.target.value)}/>
            <button disabled={disabled || !draft.trim()} aria-label="Send message">{busy ? <Loader size={21}/> : <ArrowUp size={23}/>}</button>
          </form>
          <small>Simulated orders only · Review your cart before confirming</small>
        </div>
      </section>
      {!mobileCart && view === "Genie" && panel}
    </section>
    <dialog ref={drawer} aria-label="Shopping cart" className="drawer" onClose={() => setMobileCart(false)}
      onClick={e => { if (e.target === drawer.current) setMobileCart(false); }}>{mobileCart && panel}</dialog>
    <dialog ref={dialog} aria-label="Preferences" onClose={e => {
      e.currentTarget.querySelector("form")?.reset();
      e.currentTarget.querySelector("details")?.removeAttribute("open");
      if (token && cart) setError("");
    }}>
      <form onSubmit={save} key={JSON.stringify(profile)}>
        <h2>Preferences<button type="button" aria-label="Close settings" onClick={() => dialog.current?.close()}><X/></button></h2>
        <label>City<select name="city" defaultValue={profile.city}>{cities.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Diet<select name="diet" defaultValue={profile.diet}>{Object.entries(diets).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Usual budget (₹)<input type="number" name="default_budget" min="1" required defaultValue={profile.default_budget}/></label>
        <label>Address or coordinates<input name="address" maxLength={500} defaultValue={profile.address}/></label>
        <fieldset><legend>Allergens to avoid</legend>{[...new Set(["peanut","tree_nut","gluten","dairy","egg","soy","shellfish",...profile.allergens])].map(tag => <label key={tag}><input type="checkbox" name="allergens" value={tag} defaultChecked={profile.allergens.includes(tag)}/>{tag.replaceAll("_"," ")}</label>)}</fieldset>
        <details><summary>Switch account</summary><label>Existing bearer token<input name="token" type="password" autoComplete="off" placeholder="Leave blank to keep this session"/></label>
          <button type="button" onClick={() => session()}>Start a new guest session</button></details>
        {error && <div role="alert">{error}</div>}
        <button className="primary">Save preferences</button>
      </form>
    </dialog>
  </main>;
}
