import { authenticated, profileInput } from "@/domain/auth";
import { body, respond } from "../respond";

const fields = "address, diet, allergens, default_budget, city";

export function GET(request: Request) {
  return respond(() => authenticated(request, async (db, id) => {
    const result = await db.query(`SELECT ${fields} FROM profiles WHERE user_id=$1`, [id]);
    return result.rows[0];
  }));
}

export function PUT(request: Request) {
  return respond(() => authenticated(request, async (db, id) => {
    const p = profileInput.required({ address: true }).parse(await body(request));
    const result = await db.query(`UPDATE profiles SET address=$2, diet=$3,
      allergens=$4, default_budget=$5, city=$6 WHERE user_id=$1 RETURNING ${fields}`,
      [id, p.address, p.diet, p.allergens, p.default_budget, p.city]);
    return result.rows[0];
  }));
}
