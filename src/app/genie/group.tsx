import { useEffect, useRef, useState } from "react";
import { UsersRound, X, Link2 } from "lucide-react";
import type { groupAction } from "@/domain/commerce/groups";
import { api } from "./client";
import "./group.css";

type Group = Extract<Awaited<ReturnType<typeof groupAction>>, {host:boolean}>;
const key = "twiggy.group";
export function GroupButton({token,disabled,review}: {token:string;disabled:boolean;review:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [id,setId] = useState("");
  const [group,setGroup] = useState<Group>();
  const [restaurants,setRestaurants] = useState<{id:string; name:string; cuisine:string}[]>([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [copied,setCopied] = useState(false);
  const [open,setOpen] = useState(false);
  const invite = id ? window.location.origin + "/genie#group=" + id : "";

  useEffect(() => {
    if (!token) return;
    function checkLink() {
      const code = /^#group=([a-f0-9-]{36})$/i.exec(window.location.hash)?.[1];
      setId(code || sessionStorage.getItem(key) || "");
      if (code) {
        setGroup(undefined); setOpen(true); dialog.current?.showModal();
      }
    }
    checkLink();
    window.addEventListener("hashchange",checkLink);
    return () => window.removeEventListener("hashchange",checkLink);
  },[token]);

  function reset() {
    setId(""); setGroup(undefined); setError(""); setCopied(false);
    sessionStorage.removeItem(key);
    if (window.location.hash.startsWith("#group=")) window.history.replaceState(window.history.state,"",window.location.pathname);
  }

  async function run(action:string, values:object={}) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = await (await api("groups",token,action==="create" ? {action,...values} : {action,id,...values})).json();
      if (action==="close" || action==="leave") { reset(); dialog.current?.close(); return; }
      sessionStorage.setItem(key,result.id);
      setId(result.id);
      if (window.location.hash.startsWith("#group=")) window.history.replaceState(window.history.state,"",window.location.pathname);
      if (action!=="create") setGroup(result);
      if (action==="review") { dialog.current?.close(); review(); }
    } catch(e) { setError(e instanceof Error ? e.message : "Please try again."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!open || !token) return;
    const abort = new AbortController();
    if (id && sessionStorage.getItem(key)!==id) return;
    async function update() {
      try {
        const res = await api(id ? "groups" : "genie/catalog",token,id ? {id,action:"read"} : undefined,abort.signal);
        const result = await res.json();
        if (!abort.signal.aborted) {
          if (id) setGroup(result);
          else setRestaurants(result);
        }
      } catch(e) { if (!abort.signal.aborted && e instanceof Error) setError(e.message); }
    }
    if (!busy) void update();
    const timer = id && !busy ? setInterval(update,6000) : undefined;
    return () => { abort.abort(); clearInterval(timer); };
  },[open,token,id,busy]);

  const editable = group?.state==="open";
  const picks = group?.picks ?? [];
  return <>
    <button disabled={disabled} onClick={()=>{setOpen(true); setCopied(false); setError(""); dialog.current?.showModal();}}>
      <UsersRound size={17}/>Group</button>
    <dialog ref={dialog} className="groupSheet" aria-label="Group order" onClose={()=>setOpen(false)}>
      <div className="heading"><h2>Group order</h2><button aria-label="Dismiss group" onClick={()=>dialog.current?.close()}><X/></button></div>
      {error && <p role="alert">{error}</p>}
      {!id ? <>
        <p>Pick one restaurant, then share the link. Everyone gets a seat and a menu that fits all members’ saved restrictions.</p>
        <form onSubmit={e=>{e.preventDefault(); void run("create",{restaurant:new FormData(e.currentTarget).get("restaurant")});}}>
          <label>Restaurant<select name="restaurant" required>{restaurants.map(r=><option value={r.id} key={r.id}>{r.name} · {r.cuisine}</option>)}</select></label>
          <button className="primary" disabled={busy || !restaurants.length}>Create group</button>
        </form>
      </> : !group ? <>
        <p>Joining shares your selections with the group. Your food restrictions filter the shared menu. Check your city and preferences first.</p>
        <button disabled={busy} className="primary" onClick={()=>run("join")}>Join group</button>
        <button onClick={reset}>Dismiss invite</button>
      </> : <>
        <strong>{group.restaurant}</strong>
        <p>Seat {group.me} · {group.members} of 12 joined · {group.state} · Expires {new Date(group.expires).toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit"})}</p>
        {editable && <><label>Invite link<input readOnly value={invite} onFocus={e=>e.target.select()}/></label>
          <button onClick={async ()=>{try { await navigator.clipboard.writeText(invite); setCopied(true); } catch { setError("Select the link above and copy it manually."); }}}>
            <Link2 size={16}/>{copied ? "Link copied" : "Copy invite"}</button></>}
        <h3>Shared basket · ₹{group.total}</h3>
        {!picks.length && <p>No picks yet. Add a dish below.</p>}
        {picks.map(p=><div className="groupRow" key={p.seat+p.dish_id}>
          <span>{p.seat===group.me?"You":"Seat "+p.seat} · {p.quantity} × {p.name} · ₹{p.price*p.quantity}
            {!p.valid && <b> · Remove before review</b>}</span>
          {editable && p.seat===group.me && <button disabled={busy} onClick={()=>run("set",{dish:p.dish_id,quantity:p.quantity-1})}>−1</button>}
        </div>)}
        {editable && group.host && <button className="primary" disabled={disabled || busy || !picks.length || picks.some(p=>!p.valid)}
          onClick={()=>run("review")}>Lock basket and review ₹{group.total}</button>}
        {group.state==="review" && group.host && <>
          <p>Clear your cart to unlock group edits.</p>
          <button className="primary" disabled={disabled} onClick={()=>{dialog.current?.close(); review();}}>Review order</button></>}
        {editable && <>
          <h3>Menu for everyone</h3><small>Check ingredients with the restaurant. Updates every 6 seconds.</small>
          {!group.dishes.length && <p>No matching dishes. Check the group’s city and preferences.</p>}
          {group.dishes.map(d=><div className="groupRow" key={d.id}><span>{d.name} · ₹{d.price}
            <small>{d.diet} · {d.allergens.join(", ") || "No allergens listed"}</small></span>
            <button disabled={busy} onClick={()=>run("set",{dish:d.id,quantity:1+(picks.find(p=>p.seat===group.me && p.dish_id===d.id)?.quantity??0)})}>+ Add</button></div>)}
          <button disabled={busy} onClick={()=>run(group.host?"close":"leave")}>{group.host?"Close group":"Leave group"}</button>
        </>}
        {!editable && <button onClick={reset}>Forget this link</button>}
      </>}
    </dialog>
  </>;
}
