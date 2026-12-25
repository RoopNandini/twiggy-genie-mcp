import { useEffect, useState } from "react";
import { ArrowRight, SunMoon } from "lucide-react";
import { conditions, suggest, type Weather } from "@/genie/context";
import type { Restaurant } from "@/genie/types";
import "./context.css";

export function Suggestion({catalog,budget,select}:{
  catalog:Restaurant[]; budget:number; select:(name:string)=>void;
}) {
  const [weather,setWeather] = useState<Weather>("Time only");
  const [now,setNow] = useState(()=>new Date());
  useEffect(()=>{
    const timer = setInterval(()=>setNow(new Date()),60000);
    return ()=>clearInterval(timer);
  },[]);
  const pick = suggest(catalog,budget,weather,now);
  return <div className="contextPick">
    <SunMoon size={20}/>
    {pick ? <button onClick={()=>select(pick.dish.name)}>
      <span>{pick.reason} pick · <strong>{pick.dish.name}</strong> · ₹{pick.dish.price}</span><ArrowRight size={16}/>
    </button> : <span>No picks within your budget</span>}
    <label>Weather<select value={weather} onChange={e=>setWeather(e.target.value as Weather)}>
      {conditions.map(w=><option key={w}>{w}</option>)}</select></label>
  </div>;
}
