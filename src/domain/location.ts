// undefined means a text address or blank. null means an invalid coordinate pair.
export function coordinates(address:string): [number,number] | null | undefined {
  const m = address.trim().match(/^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/);
  if (!m) return undefined;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat)<=90 && Math.abs(lng)<=180 ? [lat,lng] : null;
}
