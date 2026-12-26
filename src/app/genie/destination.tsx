import { useEffect, useRef, useState } from "react";
import { LocateFixed } from "lucide-react";
import { coordinates } from "@/domain/location";
import { cities } from "./client";
import type { Profile } from "@/genie/types";

export function Destination({profile}:{profile:Profile}) {
  const [city,setCity] = useState(profile.city);
  const [address,setAddress] = useState(profile.address);
  const [status,setStatus] = useState("");
  const request = useRef(0);
  useEffect(()=>()=>{request.current++;},[]);
  function change(value:string) {
    request.current++;
    setAddress(value);
    setStatus("");
  }
  function locate() {
    const geo = window.navigator.geolocation;
    if (!geo) return setStatus("Location unavailable. Enter coordinates or use the city centre.");
    const id = ++request.current;
    setStatus("Finding your location…");
    geo.getCurrentPosition(({coords})=>{
      if (request.current!==id) return;
      setAddress(coords.latitude.toFixed(5)+", "+coords.longitude.toFixed(5));
      setStatus("Within about "+Math.ceil(coords.accuracy)+" m. Check the city before saving.");
    },()=>{
      if (request.current===id) setStatus("Couldn’t get your location. Your destination is unchanged.");
    },{enableHighAccuracy:true,timeout:10000,maximumAge:60000});
  }
  const point = coordinates(address);
  return <>
    <label>City<select name="city" value={city} onChange={e=>{setCity(e.target.value); change("");}}>
      {cities.map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Address or coordinates<input name="address" maxLength={500} value={address} onChange={e=>change(e.target.value)}
      placeholder="Latitude, longitude or street address" aria-describedby="destinationHint"/></label>
    <div className="destinationActions">
      <button type="button" onClick={locate}><LocateFixed size={16}/>Use my location</button>
      {address && <button type="button" onClick={()=>change("")}>Use city centre</button>}
    </div>
    <small id="destinationHint" role="status">{status} {point===null ? "Use latitude ±90 and longitude ±180." :
      point ? "Saving stores this point on your profile for delivery estimates." :
      "Estimates use the "+city+" city centre. Street names alone cannot set a delivery point."}</small>
  </>;
}
