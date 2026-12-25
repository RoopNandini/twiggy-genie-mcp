import type { PoolClient } from "pg";
import { z } from "zod";
import { AuthError } from "../auth";
import { sharedMenu } from "./groupSafety";
import { changeCart, viewCart } from "./cart";

const link = z.uuid();
const schema = z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("create"), restaurant:z.string().regex(/^R\d{3}$/)}),
  z.strictObject({action:z.enum(["join","read","review","close","leave"]), id:link}),
  z.strictObject({action:z.literal("set"), id:link, dish:z.string().regex(/^D\d{4}$/), quantity:z.int().min(0).max(99)}),
]);

export async function groupAction(db:PoolClient, owner:string, body:unknown) {
  const input = schema.parse(body);
  if (input.action==="create") {
    const {rows:[group]} = await db.query(`INSERT INTO meal_groups(host,restaurant_id)
      SELECT $1,r.id FROM restaurants r JOIN profiles p ON lower(p.city)=lower(r.city)
      WHERE p.user_id=$1 AND r.id=$2 AND NOT r.is_closed RETURNING id`,[owner,input.restaurant]);
    if (!group) throw new AuthError(409,"Restaurant unavailable");
    await db.query("INSERT INTO meal_members VALUES($1,$2,1)",[group.id,owner]);
    return {id:group.id};
  }
  const {id,action} = input;
  if (action==="review") await db.query("SELECT id FROM carts WHERE user_id=$1 FOR UPDATE",[owner]);
  const {rows:[group]} = await db.query(`SELECT host,restaurant_id,state,expires_at FROM meal_groups
    WHERE id=$1 AND expires_at>clock_timestamp() FOR UPDATE`,[id]);
  if (!group) throw new AuthError(404,"Invalid or expired group invite");
  const host = group.host===owner;
  if ((action==="review" || action==="close") && !host) throw new AuthError(403,"Only the host can do that");
  const {rowCount:joined} = await db.query("SELECT seat FROM meal_members WHERE group_id=$1 AND user_id=$2",[id,owner]);
  if (action==="join" && !joined) {
    if (group.state!=="open") throw new AuthError(409,"This group is no longer open");
    const result = await db.query(`INSERT INTO meal_members(group_id,user_id,seat)
      SELECT $1,$2,n FROM generate_series(2,12) n JOIN profiles p ON p.user_id=$2
      JOIN restaurants r ON r.id=$3 AND lower(r.city)=lower(p.city)
      WHERE NOT EXISTS(SELECT 1 FROM meal_members WHERE group_id=$1 AND seat=n) ORDER BY n LIMIT 1`,[id,owner,group.restaurant_id]);
    if (!result.rowCount) throw new AuthError(409,"Group full or outside your city. Check preferences.");
  } else if (!joined) throw new AuthError(403,"Join this group first");
  if (!["read","join"].includes(action) && group.state!=="open") throw new AuthError(409,"Group is locked");
  if (action==="leave") {
    if (host) throw new AuthError(409,"Close the group instead");
    await db.query("DELETE FROM meal_members WHERE group_id=$1 AND user_id=$2",[id,owner]);
    return {};
  }
  if (action==="close") {
    await db.query("UPDATE meal_groups SET state='closed' WHERE id=$1",[id]);
    return {};
  }
  if (action==="set") {
    if (!input.quantity) await db.query("DELETE FROM meal_picks WHERE group_id=$1 AND user_id=$2 AND dish_id=$3",[id,owner,input.dish]);
    else {
      const menu = await sharedMenu(db,owner,id,group.restaurant_id);
      if (!menu.dishes.some(d=>d.id===input.dish)) throw new AuthError(409,"Dish unavailable for this group");
      if (menu.picks.reduce((n,p)=>n+(p.dish_id===input.dish && p.seat!==menu.me?p.quantity:0),input.quantity)>99)
        throw new AuthError(409,"Limit of 99 servings per dish");
      await db.query(`INSERT INTO meal_picks VALUES($1,$2,$3,$4)
        ON CONFLICT(group_id,user_id,dish_id) DO UPDATE SET quantity=excluded.quantity`,[id,owner,input.dish,input.quantity]);
    }
  }
  const {restrictions:privateFields,...menu} = await sharedMenu(db,owner,id,group.restaurant_id);
  if (action==="review") {
    if (!menu.picks.length || menu.picks.some(p=>!p.valid)) throw new AuthError(409,"Check the group selections first");
    if ((await viewCart(db,owner)).items.length) throw new AuthError(409,"Finish or clear your personal cart first");
    for (const p of menu.picks) await changeCart(db,owner,"add",p.dish_id,p.quantity);
    await db.query("UPDATE meal_groups SET state='review' WHERE id=$1",[id]);
    group.state="review";
  }
  return { id, host, state:group.state, expires:group.expires_at, ...menu };
}
