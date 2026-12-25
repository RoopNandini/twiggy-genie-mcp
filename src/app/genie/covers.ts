import type { Restaurant } from "@/genie/types";

// Tile order in restaurants-1 through restaurants-3, five columns per sheet.
// Repeated names are different photographs of the same dish.
const tiles = [
  "Paneer Butter Masala", "Aloo Paratha", "Chole Bhature", "Dal Makhani", "Kadai Paneer",
  "Gulab Jamun", "Chocolate Brownie", "Rasmalai", "Fruit Custard", "Peanut Chikki",
  "Veg Hakka Noodles", "Chilli Paneer", "Veg Manchurian", "Schezwan Fried Rice", "Veg Hakka Noodles",
  "Pani Puri", "Pav Bhaji", "Vada Pav", "Bhel Puri", "Dabeli",
  "Idli Sambar", "Masala Dosa", "Lemon Rice", "Medu Vada", "Rava Upma",
  "Paneer Tikka Salad", "Quinoa Salad", "Millet Khichdi", "Sprouts Chaat", "Paneer Tikka Salad",
  "Veg Dum Biryani", "Paneer Biryani", "Veg Dum Biryani", "Veg Dum Biryani", "Veg Dum Biryani",
  "Prawn Curry", "Veg Thali", "Fish Fry", "Crab Masala", "Veg Thali",
  "Jeera Rice", "Butter Chicken", "Rogan Josh", "Egg Fried Rice", "Kung Pao Chicken",
  "Chicken Kathi Roll", "Chettinad Chicken", "Grilled Chicken Bowl", "Mysore Masala Dosa", "Chocolate Brownie",
  "Egg Biryani", "Hyderabadi Chicken Biryani", "Mutton Biryani", "Veg Dum Biryani", "Paneer Biryani",
  "Veg Thali", "Veg Thali", "Veg Thali", "Fruit Custard", "Peanut Chikki",
];
const photos = new Map<string, number[]>();
tiles.forEach((name, index) => photos.set(name, [...(photos.get(name) ?? []), index]));

photos.set("Veg Thali (Coastal)", photos.get("Veg Thali")!);

export const chaat = /chaat|puri/i;
export const sweets = /jamun|rasmalai|chikki|brownie|custard/i;
const specialties = new Map([
  ["Chaat", chaat], ["Sweet", sweets], ["Dosa", /dosa/i], ["Biryani", /biryani/i],
  ["Grill", /grilled/i], ["Coastal", /fish|prawn|crab/i],
]);

// Input contains only eligible, matching dishes. Assign scarce choices first,
// independently of display order and whether a restaurant is saved.
export function featureRestaurants(matches: Restaurant[], sort: number) {
  const used = new Set<number>();
  const shown = new Set<string>();
  const key = sort === 2 ? "eta_minutes" : sort === 3 ? "price" : undefined;
  const choices = matches.map((r, index) => {
    const best = key && Math.min(...r.dishes.map(d => d[key]));
    const specialty = specialties.get(r.name.split(" ")[0]);
    const candidates = r.dishes.filter(d => !key || d[key] === best).map(dish => {
      const name = dish.name.replace(/ \((Combo|Large|Regular|Special)\)$/, "");
      return { dish, name, images: photos.get(name) ?? [], preferred: specialty?.test(name) ?? false };
    });
    return { r, index, candidates, count: new Set(candidates.map(c => c.name)).size };
  });
  return choices.sort((a,b) => a.count-b.count || a.r.id.localeCompare(b.r.id)).map(({r,index,candidates}) => {
    const ranked = candidates.map(c => {
      const unused = c.images.find(i => !used.has(i));
      const rank = (unused !== undefined ? 8 : 0) + (c.images.length ? 4 : 0) +
        (c.preferred ? 2 : 0) + (shown.has(c.name) ? 0 : 1);
      return { ...c, rank, cover: unused ?? c.images[0] };
    });
    const { dish, name, cover } = ranked.sort((a,b) => b.rank-a.rank || b.dish.rating-a.dish.rating)[0];
    if (cover !== undefined) used.add(cover);
    shown.add(name);
    return { ...r, index, featured: dish, cover, dishes: [dish, ...r.dishes.filter(d => d.id !== dish.id)] };
  }).sort((a,b) => key ? a.featured[key]-b.featured[key] : sort === 1 ? b.rating-a.rating : a.index-b.index);
}
