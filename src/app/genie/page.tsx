"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, Check, ChevronDown, Clock3, Code2, Leaf, Loader, MapPin, Minus, Plus, ShoppingBag,
  SlidersHorizontal, Sparkles, Sprout, Star, X } from "lucide-react";
import type { Cart, Choice, Order, Profile, Trace } from "@/genie/types";
import { Dumpling, Food, Bag } from "./art";
import { api, chat, cities, diets, follow, guest, initial } from "./client";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces/wght-italic.css";
import "./genie.css";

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
    if (turns.length) end.current?.scrollIntoView({ block: "nearest" });
  }, [turns]);

  async function send(ask: string) {
    if (!ask.trim() || busy || !token) return;
    setDraft(""); setError(""); setBusy(true); setMobileCart(false);
    let turn: Turn = { ask, text: "", traces: [] };
    setTurns(old => [...old,turn]);
    const current = approval;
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
        if (event.type === "error") turn = { ...turn, text: event.message + " Please review your cart." };
        if (event.type === "done") {
          const r = event.reply;
          turn = { ...turn, text: r.text, choices: r.choices, review: r.review };
          setApproval(r.approval); setCart(r.cart); setFavorite(r.favorite);
          if (r.order) { setOrder(r.order); setWatch(r.order.id); }
        }
        const update = turn;
        setTurns(old => [...old.slice(0,-1), update]);
      });
    } catch (e) {
      setTurns(old => [...old.slice(0,-1), { ...turn,text:messageOf(e) }]);
    } finally { setBusy(false); input.current?.focus(); }
  }

  function session(key?: string) {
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

  const disabled = busy || !token;
  return <main className="genie">
    <header>
      <div className="brand"><span><Sprout size={25} strokeWidth={2.4}/></span>twiggy<span className="period">.</span></div>
      <div className="line"/><div className="brandSub"><Sparkles size={16}/> Genie</div>
      <nav>
        <button className="location" disabled={busy} onClick={() => dialog.current?.showModal()}><MapPin size={17}/>{profile.city}<ChevronDown size={15}/></button>
        <button className="prefs" disabled={busy} aria-label="Preferences" onClick={() => dialog.current?.showModal()}><SlidersHorizontal size={16}/><span>Preferences</span></button>
        <button className="mobile" onClick={() => setMobileCart(true)} aria-label="Open cart"><ShoppingBag size={19}/>{cart?.items.length || ""}</button>
      </nav>
    </header>
    <section className="workspace">
      <section className="conversation">
        <div className="scroll">
          {!turns.length ? <div className="welcome">
            <Dumpling/>
            <h1>What are you <em>craving?</em></h1>
            <p>I’m Genie. Tell me what sounds good and I’ll find a match.</p>
            <div className="ideas">{ideas.map(([title,subtitle,prompt], i) =>
              <button disabled={disabled} key={title} onClick={() => send(prompt)}><Food kind={i}/><span><strong>{title}</strong><small>{subtitle}</small></span></button>)}</div>
            {favorite && <button className="again" disabled={disabled} onClick={() => send("Show my usual")}><Star size={15}/> From your orders · {favorite}</button>}
          </div> : <div className="thread" aria-live="polite">{turns.map((t,i) => {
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
          <form className="composer" onSubmit={e => { e.preventDefault(); send(draft); }}>
            <Sparkles size={21}/><input ref={input} aria-label="Message Genie" placeholder="Ask Genie for a dish, cuisine or budget…" value={draft} maxLength={600} onChange={e => setDraft(e.target.value)}/>
            <button disabled={disabled || !draft.trim()} aria-label="Send message">{busy ? <Loader size={21}/> : <ArrowUp size={23}/>}</button>
          </form>
          <small>Simulated orders only · Review your cart before confirming</small>
        </div>
      </section>
      {mobileCart && <button className="scrim" aria-label="Close cart" onClick={() => setMobileCart(false)}/>}
      <aside className={mobileCart ? "open" : ""}>
        <div className="asideTitle"><ShoppingBag size={21}/>Your cart<span>{cart?.items.reduce((s,i) => s+i.quantity,0) ?? 0}</span>
          <button className="mobile" onClick={() => setMobileCart(false)} aria-label="Close"><X size={20}/></button>
        </div>
        {watch && order && <section className="tracker">
          <small>{disconnected ? "Reconnecting…" : "Order #" + order.id.slice(0,8)} · {money(order.total)}</small>
          <strong>{order.status.toLowerCase().replaceAll("_"," ")}</strong>
          {order.status !== "CANCELLED" && <div>{phases.map((phase,i) => <i key={phase} className={i <= phases.indexOf(order.status) ? "on" : ""}/>)}</div>}
          {(order.can_cancel ?? order.status === "PLACED") && <button disabled={disabled} onClick={() => send("Cancel my order")}>Cancel order</button>}
        </section>}
        {hasCart && cart ? <div className="basket"><div className="restaurant">{cart.restaurant}<button disabled={disabled} onClick={() => send("Clear cart")}>Clear</button></div>
          {cart.items.map(i => <div className="item" key={i.dish_id}><strong>{i.name}</strong><span>{money(i.subtotal)}</span>
            <div className="stepper">{[-1,1].map(n => <button disabled={disabled || i.quantity+n > 99} aria-label={(n>0?"Increase ":"Decrease ")+i.name} key={n} onClick={() => send("Set "+i.dish_id+" to "+(i.quantity+n))}>{n>0 ? <Plus size={13}/> : <Minus size={13}/>}</button>)}<b>{i.quantity}</b></div>
          </div>)}
          <div className="total">Total <b>{money(cart.total)}</b></div>
          <small><Clock3 size={14}/>{cart.available ? cart.eta_minutes + " min estimated delivery" : "Check availability and preferences"}</small>
          <button className="primary review" disabled={disabled || !cart.available} onClick={() => send("Review cart")}>Review order</button>
        </div> : <section className="empty"><Bag/><strong>Your bag is empty</strong><p>Tell Genie what you’re in the mood for to get started.</p></section>}
        <section className="summary"><div><Leaf size={16}/>Food preferences <button disabled={busy} onClick={() => dialog.current?.showModal()}>Edit</button></div>
          <p>{diets[profile.diet]} · {money(profile.default_budget)} budget</p>
          <small>{profile.allergens.length ? "Avoiding " + profile.allergens.join(", ") : "No allergens selected"}</small>
        </section>
      </aside>
    </section>
    <dialog ref={dialog} aria-label="Preferences">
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
