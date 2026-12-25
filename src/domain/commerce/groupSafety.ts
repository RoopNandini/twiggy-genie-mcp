import type { PoolClient } from "pg";
import { AuthError } from "../auth";
import { setOwner } from "../db";
import { blocked, type SafetyRow } from "./safety";
import { labels } from "./labels";

export async function sharedMenu(db: PoolClient, owner: string, group: string, restaurant: string) {
  const { rows: members } = await db.query<{user_id:string; seat:number}>(
    "SELECT user_id,seat FROM meal_members WHERE group_id=$1 ORDER BY seat", [group]);
  const me = members.find(m => m.user_id === owner);
  if (!me) throw new AuthError(403, "Join this group first");
  const { rows: menu } = await db.query<{
    id:string; name:string; diet:string; allergens:string[]; price:number; city:string; is_closed:boolean; restaurant:string;
  }>(`SELECT d.id,d.name,d.diet,d.allergens,d.price,r.city,r.is_closed,r.name AS restaurant
      FROM restaurants r JOIN dishes d ON r.id=d.restaurant_id WHERE r.id=$1 ORDER BY d.id FOR SHARE OF r,d`,[restaurant]);
  if (!menu.length) throw new AuthError(409,"Menu unavailable");
  // Only read safety fields for database-resolved members. Restore transaction-local
  // RLS identity before doing anything with the caller's personal cart.
  const restrictions: (Pick<SafetyRow,"user_diet"|"user_allergens"> & {city:string})[] = [];
  for (const member of members) {
    await setOwner(db,member.user_id);
    const { rows:[profile] } = await db.query<Pick<SafetyRow,"user_diet"|"user_allergens"> & {city:string}>(
      "SELECT city,diet AS user_diet,allergens AS user_allergens FROM profiles WHERE user_id=$1 FOR SHARE",[member.user_id]);
    const { rows:[chat] } = await db.query("SELECT context->'avoid' AS avoid FROM genie_state WHERE user_id=$1 FOR SHARE",[member.user_id]);
    restrictions.push({...profile, user_allergens:[...profile.user_allergens,...(chat?.avoid ?? [])]});
  }
  await setOwner(db,owner);
  const allowed = menu.filter(d => !d.is_closed && restrictions.every(p =>
    d.city.toLowerCase() === p.city.toLowerCase() && !blocked({...d,...p})));
  const { rows } = await db.query<{seat:number; dish_id:string; quantity:number}>(
    `SELECT seat,dish_id,quantity FROM meal_picks JOIN meal_members USING(group_id,user_id)
     WHERE group_id=$1 ORDER BY seat,dish_id`,[group]);
  const picks = rows.map(p => {
    const dish = menu.find(d => d.id === p.dish_id)!;
    return {...p, name:labels.dish(dish.name), price:dish.price, valid:allowed.includes(dish)};
  });
  return { restrictions, me:me.seat, members:members.length, restaurant:labels.restaurant(menu[0].restaurant),
    dishes:allowed.map(d => ({id:d.id,name:labels.dish(d.name),price:d.price,diet:d.diet,allergens:d.allergens})),
    picks, total:picks.reduce((sum,p) => sum+p.price*p.quantity,0) };
}

export async function groupReview(db:PoolClient, owner:string) {
  const { rows:[group] } = await db.query(
    "SELECT id,restaurant_id,expires_at>clock_timestamp() AS active FROM meal_groups WHERE host=$1 AND state='review' FOR UPDATE",[owner]);
  if (!group) return;
  if (!group.active) throw new AuthError(409,"Group expired. Clear the cart to start again.");
  const {restrictions,picks} = await sharedMenu(db,owner,group.id,group.restaurant_id);
  if (!picks.length || picks.some(p => !p.valid)) throw new AuthError(409,"Group preferences changed. Clear the cart and review the group.");
  const {rows:items} = await db.query("SELECT dish_id,quantity FROM cart_items WHERE user_id=$1",[owner]);
  if (items.length !== new Set(picks.map(p=>p.dish_id)).size ||
      items.some(i => i.quantity !== picks.reduce((n,p)=>n+(p.dish_id===i.dish_id?p.quantity:0),0))) {
    throw new AuthError(409,"Group basket changed. Clear the cart and try again.");
  }
  return { id:group.id, restrictions, picks };
}
