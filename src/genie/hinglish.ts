// Translate only known phrases. Consent is always the original literal "yes".
const phrases: [RegExp, string][] = [
  [/^(?:mera )?cart (?:dikhao|dikha do)$/, "show cart"],
  [/^(?:mera )?order (?:kahan|kaha) hai\??$/, "track my order"],
  [/^(?:mera )?cart (?:khali|khaali) kar do$/, "clear cart"],
  [/^(?:mera )?order cancel kar do$/, "cancel my order"],
  [/^(?:order|cart) (?:review karo|check karo|ka preview dikhao)$/, "review cart"],
  [/^(?:haan|ha|han|haan ji|order kar do|order karna hai)$/, "review cart"],
  [/^(?:nahi|nahin|nhi|rehne do)$/, "no"],
  [/^(?:pehla|pehli|pahla)(?: wala| wali)?(?: add kar do| daal do)?$/, "add first"],
  [/^(?:doosra|dusra|dusri|doosri)(?: wala| wali)?(?: add kar do| daal do)?$/, "add second"],
  [/^(?:teesra|tisra)(?: wala)?(?: add kar do| daal do)?$/, "add third"],
  [/^isse (?:aur )?sasta(?: dikhao)?$/, "anything cheaper"],
  [/^kuch aur(?: dikhao)?$/, "something else"],

  [/^(?:mujhe|mere liye|bhai)\s+(?!yes\b|add\b|order\b|cancel\b|remove\b|clear\b|set\b)/, ""],
  [/\b(?:moongfali|mungfali|moongphali)\b/g, "peanut"],
  [/\b(?:dudh|doodh)\b/g, "milk"], [/\b(?:anda|ande)\b/g, "egg"],
  [/\b(\w+) se allergy (?:hai|h)\b/g, "allergic to $1"],
  [/\b(\w+) ki allergy (?:hai|h)\b/g, "allergic to $1"],
  [/\b(?:bina|bagair) (\w+)(?: ke)?\b/g, "without $1"],
  [/\b(\w+) (?:ke bina|nahi chahiye|mat daalna)\b/g, "without $1"],
  [/\b(\d+)\s*(?:rs|rupees|rupaye|rupay)?\s*(?:ke andar|tak|mein|me)\b/g, "up to $1"],
  [/\b(\d+)\s*(?:rs|rupees|rupaye)?\s*se (?:kam|kum)\b/g, "under $1"],
  [/\b(?:kam|kum) (?:teekha|tikha|spicy)\b/g, "mild"],
  [/\b(?:teekha|tikha|chatpata)\b/g, "spicy"],
  [/\b(?:meetha|mitha|mithai)\b/g, "dessert"],
  [/\b(?:jaldi|fatafat)\b/g, "quick"], [/\b(?:sasta|sasti|saste)\b/g, "cheap"],
  [/\b(?:bhook lagi hai|kya khau|kya khaun|kuch achha|kuch accha)\b/g, "recommend"],

  [/\b(?:dikhao|dikha do|batao|chahiye|chahie|dikhana)\b/g, "show"],
];

export function hinglish(input: string) {
  const original = input.toLowerCase().trim();
  let text = original.replace(/\s+/g," ");
  for (const [pattern,replacement] of phrases) {
    text = text.replace(pattern,replacement);
  }
  text = text.replace(/^(ek|do|teen|chaar) (?=dosa|idli|paneer|biryani|paratha|thali|samosa|veg|chicken|masala)/, (_,word:string) => String(["","ek","do","teen","chaar"].indexOf(word)));
  return { text, translated: original !== text && original.replace(/\s+/g," ") !== text };
}
