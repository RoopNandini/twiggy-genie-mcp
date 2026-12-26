import { coordinates } from "@/domain/location";
import { Suggestion } from "./context";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpDown, Check, ChevronLeft, ChevronRight, Clock3, Heart, History,
  Leaf, Plus, Search, ShoppingBag, Sparkles, Star, X } from "lucide-react";
import type { Cart, Order, Profile, Restaurant } from "@/genie/types";
import { chaat, featureRestaurants, sweets } from "./covers";
import { api, diets } from "./client";

export type View = "Explore" | "Saved" | "Orders" | "Genie";
type Past = Order & { restaurant: string; items: Cart["items"]; placed_at: string };
type Props = {
  token: string; profile: Profile; view: View; cart?: Cart; order?: Order; favorite?: string;
  busy: boolean; error: string; retry: () => void; preferences: () => void;
  ask: (text: string, label?: string) => void; add: (text: string, label: string) => void;
  openCart: () => void;
};
function RestaurantPhoto({ cover }: { cover?: number }) {
  if (cover === undefined) return <span className="photo" aria-hidden="true"/>;
  const column = cover % 5;
  const row = Math.floor(cover / 5) % 4;
  return <span className="photo" aria-hidden="true"><i className="cover" style={{
    backgroundImage: "url(/food/restaurants-" + (1 + Math.floor(cover / 20)) + ".webp)",
    backgroundPosition: (0.5 + column * 24.75) + "% " + (0.65 + row * 32.9) + "%",
  }}/></span>;
}

const groups: [string, number, RegExp][] = [
  ["Dosa",0,/dosa/i], ["Paneer",1,/paneer/i], ["Biryani",5,/biryani/i],
  ["Noodles",2,/noodles/i], ["Chaat",3,chaat], ["Desserts",4,sweets],
  ["Idli",8,/idli/i], ["Dal",9,/dal makhani/i], ["Pav Bhaji",11,/pav bhaji/i],
  ["Salads",6,/salad/i], ["Paratha",14,/paratha/i], ["Rice",15,/rice/i], ["Prawns",7,/prawn/i],
];
const sorts = ["Recommended", "Highest rated", "Fastest delivery", "Lowest price"];
const savedKey = "twiggy.saved";

function Photo({ tile }: { tile: number }) {
  // Each tile occupies one quarter of a single local sprite in both directions.
  return <span aria-hidden="true" className="photo"><i style={{
    backgroundPosition: (0.6 + (tile % 4) * 32.93) + "% " + (0.6 + Math.floor(tile / 4) * 32.93) + "%",
  }}/></span>;
}

function HeartButton({ on, toggle, name }: { on: boolean; toggle: () => void; name: string }) {
  return <button className="love" aria-label={(on ? "Unsave " : "Save ") + name} aria-pressed={on} onClick={toggle}>
    <Heart size={18} fill={on ? "currentColor" : "none"}/></button>;
}

export function Explore({ token, profile, view, cart, order, favorite, busy, error, retry, preferences, ask, add, openCart }: Props) {
  const [catalog,setCatalog] = useState<Restaurant[]>();
  const [history,setHistory] = useState<Past[]>();
  const [saved,setSaved] = useState<string[]>([]);
  const [failed,setFailed] = useState(false);
  const [reload,setReload] = useState(0);
  const [query,setQuery] = useState("");
  const [group,setGroup] = useState("");
  const [sort,setSort] = useState(0);
  const [fast,setFast] = useState(false);
  const [budget,setBudget] = useState(false);
  const [rated,setRated] = useState(false);
  const [selected,setSelected] = useState<Restaurant>();
  const [dish,setDish] = useState("");
  const [replace,setReplace] = useState("");
  const menu = useRef<HTMLDialogElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const orders = view === "Orders";
  const menuDishes = selected?.dishes.filter(d => d.name.toLowerCase().includes(dish.trim().toLowerCase())) ?? [];

  useEffect(() => {
    try {
      const ids: unknown = JSON.parse(sessionStorage.getItem(savedKey) ?? "[]");
      setSaved(Array.isArray(ids) ? ids.filter(id => typeof id === "string") : []);
    } catch { setSaved([]); }
  }, [token]);
  useEffect(() => {
    if (!token) return;
    const abort = new AbortController();
    setFailed(false);
    async function load() {
      const res = await api(orders ? "orders" : "genie/catalog", token, undefined, abort.signal);
      const data = await res.json();
      if (!abort.signal.aborted) {
        if (orders) setHistory(data);
        else setCatalog(data);
      }
    }
    load().catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [orders, token, reload, profile, order?.status]);
  useEffect(() => {
    setQuery(""); setGroup(""); setFast(false); setRated(false); setBudget(false); setSort(0);
  }, [view]);

  function toggle(id: string) {
    const updated = saved.includes(id) ? saved.filter(key => key !== id) : [...saved, id];
    setSaved(updated);
    try { sessionStorage.setItem(savedKey, JSON.stringify(updated)); } catch { /* Keep the in-memory selection. */ }
  }
  function clear() {
    setQuery(""); setGroup(""); setFast(false); setBudget(false); setRated(false); setSort(0);
  }
  const categories = groups.filter(([, , match]) => catalog?.some(r => r.dishes.some(d => match.test(d.name))));
  const category = groups.find(([name]) => name === group);
  const term = query.toLowerCase().trim();
  const food = groups.find(([label]) => label.toLowerCase() === term)?.[2] ??
    (term === "sweet" || term === "sweets" ? sweets : undefined);
  const matches = (catalog ?? []).flatMap(r => {
    if (rated && r.rating < 4) return [];
    const match = !food && [r.name, r.cuisine, r.id].some(v => v.toLowerCase().includes(term));
    const dishes = r.dishes.filter(d => (food ? food.test(d.name) : match || d.name.toLowerCase().includes(term)) &&
      (!category || category[2].test(d.name)) && (!fast || d.eta_minutes <= 30) &&
      (!budget || d.price <= profile.default_budget));
    return dishes.length ? [{ ...r, dishes }] : [];
  });
  const cards = featureRestaurants(matches, sort).filter(r => view !== "Saved" || saved.includes(r.id));

  const warning = failed || error ? <div role="alert">{error || "Couldn’t load this list."} <button onClick={() => {
    setReload(n => n+1); retry();
  }}>Try again</button></div> : null;
  if (orders) return <div className="market">
    <h1>My orders</h1><p>Your 20 most recent simulated orders</p>{warning}
    {!history && !failed && !error && <p role="status">Loading orders…</p>}
    {history?.length === 0 && <div className="nothing"><History/><h2>No orders yet</h2>
      <button className="primary" onClick={() => ask("Recommend a meal")}>Find a meal <ArrowRight size={16}/></button></div>}
    <div className="past">{history?.map(o => <article key={o.id}>
      <small>{new Date(o.placed_at).toLocaleString("en-IN")} · #{o.id.slice(0,8)}</small>
      <h3>{o.restaurant} <span>₹{o.total}</span></h3>
      <p>{o.items.map(i => i.quantity + " × " + i.name).join(", ")}</p>
      <div><strong>{o.status.toLowerCase().replaceAll("_"," ")}</strong>
        {o.id === order?.id && order.can_cancel && <button onClick={openCart}>Track</button>}
        <button disabled={busy} onClick={() => ask("Reorder " + o.id, "Order again from " + o.restaurant)}>Order again</button>
      </div></article>)}</div>
  </div>;

  return <div className="market">
    {view === "Explore" ? <>
      <section className="hero">
        <h1>What are you<br/><em>craving?</em></h1>
        <form onSubmit={e => { e.preventDefault(); results.current?.scrollIntoView({block:"start"}); }}>
          <Search size={21}/><input type="search" aria-label="Search dishes or restaurants" value={query}
            placeholder="Dishes or restaurants" onChange={e => { setQuery(e.target.value); setGroup(""); }}/>
          <button aria-label="Show search results"><ArrowRight size={21}/></button>
        </form>
        <button className="personal" disabled={busy || !token} onClick={() => ask(favorite ? "Show my usual" : "Surprise me")}>
          <Sparkles size={16}/>{favorite ? "Your usual · " + favorite : "Let Genie surprise me"}<ArrowRight size={15}/>
        </button>
      </section>
      {!term && !group && catalog && <Suggestion catalog={catalog} budget={profile.default_budget} select={name=>{
        clear(); setQuery(name); results.current?.scrollIntoView({block:"start"});
      }}/>}
      {!term && <section className="byDish">
        <div className="heading"><h2>Explore by dish</h2><div>{[-1,1].map(n => <button key={n}
          aria-label={n < 0 ? "Previous dishes" : "More dishes"} onClick={() => rail.current?.scrollBy({left:n * rail.current.clientWidth * .75,behavior:"smooth"})}>
          {n < 0 ? <ChevronLeft size={18}/> : <ChevronRight size={18}/>}</button>)}</div></div>
        <div className="rail" ref={rail}>{(catalog ? categories : groups.slice(0,9)).map(([label,tile]) =>
          <button key={label} aria-pressed={label === group} disabled={!catalog} onClick={() => {
            setGroup(label === group ? "" : label);
            results.current?.scrollIntoView({block:"nearest"});
          }}><Photo tile={tile}/>{label}</button>)}</div>
      </section>}
    </> : <><h1>Saved restaurants</h1><p>Available favorites from this browser session in {profile.city}</p></>}
    <section className="list" ref={results}>
      <div className="heading"><h2>{term ? "Search results" : group ? group + " near you" : view === "Saved" ? "Your favorites" : "Restaurants near you"}</h2>
        <label className="sort"><ArrowUpDown size={16}/>{sorts[sort]}<select aria-label="Sort restaurants" value={sort} onChange={e => setSort(Number(e.target.value))}>
          {sorts.map((v,i) => <option key={v} value={i}>{v}</option>)}</select></label></div>
      <button className="destinationNote" onClick={preferences}>Delivery to {coordinates(profile.address) ? "your saved point" : profile.city+" city centre"} · Change</button>
      <div className="filters">
        <button onClick={preferences}><Leaf size={15}/>{diets[profile.diet]}</button>
        <button aria-pressed={fast} onClick={() => setFast(!fast)}><Clock3 size={15}/>Within 30 min</button>
        <button aria-pressed={rated} onClick={() => setRated(!rated)}><Star size={15}/>4.0+</button>
        <button aria-pressed={budget} onClick={() => setBudget(!budget)}>Up to ₹{profile.default_budget}</button>
        {(fast || rated || budget || term || group || !!sort) && <button onClick={clear}>Clear filters <X size={14}/></button>}
      </div>
      {warning}
      {!catalog && !failed && !error && <div className="cards" role="status" aria-label="Loading restaurants">{[1,2,3,4].map(n => <div key={n} className="placeholder"/>)}</div>}
      {catalog && !cards.length && <div className="nothing"><Search/><h2>{view === "Saved" && !saved.length ? "Tap a heart to save a restaurant" : "No matching restaurants"}</h2>
        <p>Results reflect your city, diet and allergen filters.</p><button onClick={clear}>Reset search filters</button></div>}
      <div className="cards">{cards.map(r => <article key={r.id}>
        <button className="eatery" aria-haspopup="dialog" aria-label={`View menu for ${r.name}, ${r.cuisine}, rated ${r.rating}, ${r.featured.name} ₹${r.featured.price}, ${r.featured.eta_minutes} min`}
          onClick={() => { setSelected(r); setDish(""); setReplace(""); menu.current?.showModal(); }}>
          <RestaurantPhoto cover={r.cover}/><span className="eta"><Clock3 size={13}/>{r.featured.eta_minutes} min</span>
          <span className="title">{r.featured.name}<b title="Restaurant rating"><Star size={13} fill="currentColor"/>{r.rating.toFixed(1)}</b></span>
          <span className="sub">₹{r.featured.price} · {r.cuisine}{r.distance_km != null && " · "+r.distance_km+" km"}</span>
          <span className="sub venue">At {r.name}</span>
        </button>
        <HeartButton name={r.name} on={saved.includes(r.id)} toggle={() => toggle(r.id)}/>
      </article>)}</div>
      <p className="caption">Straight-line distances to {coordinates(profile.address) ? "your saved point" : profile.city+" city centre"} · Illustrative images · Simulated orders</p>
    </section>
    <dialog className="menuSheet" ref={menu} aria-label="Restaurant menu" onClick={e => { if (e.target === menu.current) menu.current.close(); }}>
      {selected && <div>
        <div className="menuTop"><div className="heading"><h2>{selected.name}</h2><button aria-label="Close menu" onClick={() => menu.current?.close()}><X/></button></div>
          <p>{selected.cuisine} · ★ {selected.rating} · {selected.city}</p>
          <input type="search" aria-label="Search menu" placeholder="Search this menu" value={dish} onChange={e => { setDish(e.target.value); setReplace(""); }}/>
          {warning}</div>
        {menuDishes.map(d => {
          const swap = !!cart?.items.length && cart.restaurant_id !== selected.id;
          const qty = cart?.items.find(item => item.dish_id === d.id)?.quantity;
          return <div className="menuLine" key={d.id} role="group" aria-label={d.name + " · " + d.id}><div>
            <small>{d.id === selected.dishes[0].id && <b>Featured · </b>}{d.diet} · ★ {d.rating} · {d.eta_minutes} min · Spice {d.spice_level}/5</small>
            <strong id={"dish-" + d.id}>{d.name} · ₹{d.price}</strong><small>{d.allergens.length ? "Contains " + d.allergens.join(", ").replaceAll("_"," ") : "No allergens listed"}</small>
          </div><button disabled={busy || qty === 99}
            aria-describedby={"dish-" + d.id}
            aria-label={swap && replace === d.id ? "Replace cart with " + d.name : "Add " + d.name}
            onClick={() => {
            if (swap && replace !== d.id) { setReplace(d.id); return; }
            add((swap ? "Replace cart with " : "Add 1 ") + d.id, (swap ? "Replace cart with " : "Add ") + d.name);
            setReplace("");
          }}>{swap && replace === d.id ? "Replace cart?" : qty ? <><Check size={15}/>{qty} in cart <Plus size={14}/></> : <><Plus size={15}/>Add</>}</button></div>;
        })}
        {!menuDishes.length && <p>No matching dish.</p>}
        <div className="menuFoot"><small role="status">{menuDishes.length} matching {menuDishes.length === 1 ? "dish" : "dishes"} · Check ingredients with the restaurant.</small>
          {!!cart?.items.length && <button className="primary" onClick={() => { menu.current?.close(); openCart(); }}><ShoppingBag size={16}/>View cart · ₹{cart.total}</button>}</div>
      </div>}
    </dialog>
  </div>;
}
