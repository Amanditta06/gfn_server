// =========================================================================
// ha/shipSkins.js — HEAVY AIR Naval: ship SKINS (camouflage paint jobs and sci-fi finishes). Pure data, shared by the server (prices, ownership) and the client
// (3D paint in shipSkinPaint.js, shipyard list). Every skin fits every ship; the price grows with the ship's own price.
// =========================================================================
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * kind "camo"  : painted pattern on the hull sides, matching colours on the superstructure
 * kind "scifi" : dark metallic armour with glowing (emissive) lines, animated; more expensive
 * pat: blotch = big irregular disruptive polygons | dazzle = razzle-dazzle angular stripes | wave = long wave bands | tiger = diagonal stripes
 * c: [base, dark, light, extra]   (hull colours)   up: superstructure colour   dk: dark parts   dc: deck colour
 */
export const SHIP_SKINS = [
  { id: "ocean_blue", name: "Ocean Blue", kind: "camo", pat: "blotch", c: ["#4f6f8f", "#243b57", "#9bb7cf"], up: "#6d89a3", dk: "#2c3f55", dc: "#3e4f60", note: "Three-tone disruptive blues: hard to range against the sea." },
  { id: "midnight_navy", name: "Midnight Navy", kind: "camo", pat: "blotch", c: ["#1f2d44", "#0d1626", "#43587a"], up: "#2b3b57", dk: "#101a2b", dc: "#1b2536", note: "Almost black navy for night actions." },
  { id: "dazzle_blue", name: "Razzle Dazzle", kind: "camo", pat: "dazzle", c: ["#e9eef2", "#16202c", "#4f86b5", "#8fb8d6"], up: "#cfd8df", dk: "#1a2430", dc: "#46525e", note: "Angular black / white / blue stripes that break up the ship's heading." },
  { id: "sea_green", name: "Sea Green", kind: "camo", pat: "blotch", c: ["#58735e", "#2b4233", "#a3b894"], up: "#6d8873", dk: "#2c4034", dc: "#415347", note: "Atlantic green-grey disruptive scheme." },
  { id: "jungle_tiger", name: "Jungle Tiger", kind: "camo", pat: "tiger", c: ["#5c7a45", "#22331c", "#a0b36a"], up: "#6a8651", dk: "#26361f", dc: "#3b4a2f", note: "Bold diagonal stripes in jungle greens." },
  { id: "arctic_wave", name: "Arctic Wave", kind: "camo", pat: "wave", c: ["#d9e3ea", "#7f95a8", "#f4f8fb"], up: "#e1e9ee", dk: "#6d8194", dc: "#a9b7c3", note: "Snow-white and ice-grey bands for the northern seas." },
  { id: "neon_circuit", name: "Neon Circuit", kind: "scifi", pat: "circuit", c: ["#121a26", "#070b12", "#1d2b3f"], glow: "#27e6ff", up: "#18212f", dk: "#0b1018", dc: "#101722", mult: 3.4, note: "Gunmetal plating with a living cyan circuit grid." },
  { id: "crimson_core", name: "Crimson Core", kind: "scifi", pat: "hex", c: ["#1a1113", "#09050a", "#2c1a20"], glow: "#ff3b2e", up: "#241519", dk: "#0e0709", dc: "#170d10", mult: 3.8, note: "Black reactor armour, molten red hex cells pulsing underneath." },
  { id: "nebula", name: "Nebula", kind: "scifi", pat: "nebula", c: ["#1b1236", "#0a0720", "#3a2a70"], glow: "#b46bff", glow2: "#2fe0c0", up: "#241a47", dk: "#0d0a22", dc: "#150f30", mult: 4.4, note: "Deep-space violet hull full of drifting purple and teal light." }
];
export const SKIN_BY_ID = Object.fromEntries(SHIP_SKINS.map((s) => [s.id, s]));
export const isSkinId = (id) => typeof id === "string" && Boolean(SKIN_BY_ID[id]);

/** Silver price of a skin for a given ship definition (starter ships have price 0: a flat floor applies) */
export function skinPrice(def, skin) {
  const sk = typeof skin === "string" ? SKIN_BY_ID[skin] : skin;
  if (!sk) return 0;
  const base = Math.max(def.price || 0, 700 + (def.tier || 1) * 900);
  if (sk.kind === "scifi") return Math.round(clamp(base * 0.1 * (sk.mult || 3.4), 4000, 90000) / 100) * 100;
  return Math.round(clamp(base * 0.07, 900, 16000) / 100) * 100;
}
