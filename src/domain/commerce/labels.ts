// Only reviewed v1 labels can reach commerce responses. Free-form descriptions
// stay in raw_notes. Unknown or modified labels are replaced, never interpreted.
export const dishes = new Set([
  "Aloo Paratha", "Bhel Puri", "Butter Chicken", "Chettinad Chicken", "Chicken Kathi Roll",
  "Chilli Paneer", "Chocolate Brownie", "Chole Bhature", "Crab Masala", "Dabeli",
  "Dal Makhani", "Egg Biryani", "Egg Fried Rice", "Fish Fry", "Fruit Custard",
  "Grilled Chicken Bowl", "Gulab Jamun", "Hyderabadi Chicken Biryani", "Idli Sambar",
  "Jeera Rice", "Kadai Paneer", "Kung Pao Chicken", "Lemon Rice", "Masala Dosa",
  "Medu Vada", "Millet Khichdi", "Mutton Biryani", "Mysore Masala Dosa", "Paneer Biryani",
  "Paneer Butter Masala", "Paneer Tikka Salad", "Pani Puri", "Pav Bhaji", "Peanut Chikki",
  "Prawn Curry", "Quinoa Salad", "Rasmalai", "Rava Upma", "Rogan Josh", "Schezwan Fried Rice",
  "Sprouts Chaat", "Vada Pav", "Veg Dum Biryani", "Veg Hakka Noodles", "Veg Manchurian", "Veg Thali", "Veg Thali (Coastal)",
]);
const restaurant = /^(Spice|Royal|Biryani|Desi|Tadka|Sweet|Urban|Dragon|Coastal|Green|Dosa|Masala|Chaat|Tiffin|Grill) (Point|Junction|Cafe|Kitchen|Corner|House|Express|Darbar|Co|Hub) [0-9]{1,3}$/;
const cuisines = new Set(["Biryani", "Seafood", "Chinese", "Desserts", "Healthy", "North Indian", "South Indian", "Street Food"]);
const cities = new Set(["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]);

export const labels = {
  restaurant: (name: string) => restaurant.test(name) ? name : "Restaurant",
  city: (name: string) => cities.has(name) ? name : "Unknown city",
  cuisine: (name: string) => cuisines.has(name) ? name : "Other",
  dish(name: string) {
    const base = name.replace(/ \((Combo|Large|Regular|Special)\)$/, "");
    return dishes.has(base) ? name : "Dish";
  },
};
