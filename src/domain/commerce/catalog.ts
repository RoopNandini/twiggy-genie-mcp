import { coordinates } from "../location";
import type { PoolClient } from "pg";
import { z } from "zod";
import { blocked, diets } from "./safety";
import { labels } from "./labels";
import { AuthError, preferences } from "../auth";

const centers: Record<string, [number, number]> = {
  bengaluru: [12.9716, 77.5946], mumbai: [19.076, 72.8777],
  delhi: [28.6139, 77.209], hyderabad: [17.385, 78.4867],
  chennai: [13.0827, 80.2707], pune: [18.5204, 73.8567],
};

function trip(lat: number, lng: number, city: string, address: string) {
  const point = coordinates(address);
  const destination = point === undefined ? centers[city.toLowerCase()] : point;
  if (!Array.isArray(destination) || Math.abs(destination[0]) > 90 || Math.abs(destination[1]) > 180) {
    throw new AuthError(400, "Unsupported delivery coordinates or city");
  }
  const [toLat, toLng] = destination;
  const rad = Math.PI / 180;
  const a = Math.sin((toLat - lat) * rad / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(toLat * rad) * Math.sin((toLng - lng) * rad / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, a)));
  return { travel_minutes: Math.ceil(km * 60 / 20), distance_km: Number(km.toFixed(1)),
    destination: point ? "coordinates" : "city_centre" };
}

export function travelMinutes(lat: number, lng: number, city: string, address: string) {
  return trip(lat,lng,city,address).travel_minutes;
}

const price = z.coerce.number().int().nonnegative();
export const filters = z.strictObject({
  cuisine: z.string().trim().min(1).max(100).optional(),
  diet: preferences.shape.diet.optional(),
  min_price: price.optional(), max_price: price.optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
  max_eta: z.coerce.number().int().positive().optional(),
}).refine(f => (f.min_price ?? 0) <= (f.max_price ?? Infinity));

export async function catalog(db: PoolClient, owner: string, f: z.infer<typeof filters>, restaurant?: string) {
  const { rows } = await db.query(`
    SELECT r.id, r.name, r.city, r.cuisine, r.rating::float8 AS rating,
      r.lat, r.lng, r.is_closed, p.address, p.diet AS user_diet, p.allergens AS user_allergens, d.id AS dish_id, d.name AS dish_name,
      d.price, d.prep_minutes, d.diet, d.allergens, d.spice_level, d.rating::float8 AS dish_rating
    FROM profiles p JOIN restaurants r ON lower(r.city)=lower(p.city)
    JOIN dishes d ON d.restaurant_id=r.id
    WHERE p.user_id=$1 AND ($2::text IS NULL OR r.id=$2)
      AND ($2 IS NOT NULL OR NOT r.is_closed)
      AND ($3::text IS NULL OR lower(r.cuisine)=lower($3))
      AND ($4::text[] IS NULL OR d.diet=ANY($4))
      AND d.price BETWEEN $5 AND $6 AND r.rating >= $7
    ORDER BY r.rating DESC, r.id, d.price, d.id`,
    [owner, restaurant ?? null, f.cuisine ?? null, f.diet ? diets[f.diet] : null,
      f.min_price ?? 0, f.max_price ?? 2147483647, f.min_rating ?? 0]);
  if (restaurant && !rows.length) throw new AuthError(404, "Menu unavailable in this city");
  if (rows[0]?.is_closed) throw new AuthError(409, "Restaurant closed");

  const groups = new Map<string, {
    id: string; name: string; city: string; cuisine: string; rating: number;
    travel_minutes: number; distance_km:number; destination:string; dishes: { id: string; name: string; rating: number; diet: string; allergens: string[]; spice_level: number; price: number; prep_minutes: number; eta_minutes: number }[];
  }>();
  for (const row of rows) {
    if (blocked(row)) continue;
    const { id, name, city, cuisine, rating, lat, lng, address } = row;
    const travel = groups.get(id) ?? trip(lat, lng, city, address);
    const eta = row.prep_minutes + travel.travel_minutes;
    if (f.max_eta !== undefined && eta > f.max_eta) continue;
    if (!groups.has(id)) groups.set(id, {
      id, name: labels.restaurant(name), city: labels.city(city), cuisine: labels.cuisine(cuisine),
      rating, ...travel, dishes: [],
    });
    groups.get(id)!.dishes.push({
      id: row.dish_id, name: labels.dish(row.dish_name), rating: row.dish_rating,
      diet: row.diet, allergens: row.allergens, spice_level: row.spice_level,
      price: row.price, prep_minutes: row.prep_minutes, eta_minutes: eta,
    });
  }
  if (restaurant && !groups.size) throw new AuthError(409, "No compatible dishes");
  return [...groups.values()];
}
