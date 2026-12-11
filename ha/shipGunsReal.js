// =========================================================================
// ha/shipGunsReal.js — HEAVY AIR Naval: real-world rate of fire of the GUN BATTERIES (main / secondary groups), per BARREL.
// Each rule = [nation or "*", min calibre mm, max calibre mm, first year, last year, rounds per minute per barrel, gun model].
// The numbers are the practical SUSTAINED rates of the real weapons (hand-loaded WWI / WWII guns are slow, rapid-fire turrets and the modern
// automatic guns are fast), so a 1917 4-inch gun is no longer a machine gun and a 5in/54 or an AK-130 is no longer a cannon of the 1900s.
// First matching rule wins; no match -> the generic calibre table of ships.js. Pure data (client + server).
// =========================================================================
const R = [
  // ---- 57 / 40 / 25 mm automatic guns used as the MAIN battery of small craft
  ["britain", 56, 58, 2000, 2100, 220, "Bofors 57 mm Mk 3"],
  ["britain", 56, 58, 0, 1949, 60, "Molins 57 mm (6-pdr auto)"],
  ["ussr", 56, 58, 0, 2100, 200, "AK-725 57 mm"],
  ["*", 56, 58, 1950, 2100, 200, "Bofors 57 mm"],
  ["*", 39.5, 40.5, 0, 2100, 120, "Bofors 40 mm L/60"],
  ["*", 24, 26, 1980, 2100, 180, "Mk 38 25 mm"],
  // ---- 76 mm
  ["usa", 76, 76, 0, 1939, 12, "3in/23 Mk 2"],
  ["britain", 76, 76, 1950, 1969, 60, "3in/70 Mk 6 (capped)"],
  ["*", 76, 76, 0, 1949, 20, "3in/50 / QF 3in"],
  ["*", 76, 76, 1950, 1969, 45, "twin 3in (Mk 33 / AK-726)"],
  ["ussr", 76, 76, 1970, 2100, 100, "AK-176 76 mm"],
  ["*", 76, 76, 1970, 2100, 85, "OTO Melara 76/62 Compact"],
  ["*", 88, 88, 0, 2100, 15, "8.8 cm SK C/32"],
  // ---- 100 - 105 mm
  ["japan", 99, 101, 0, 1949, 19, "10 cm/65 Type 98"],
  ["ussr", 99, 101, 0, 1959, 15, "100 mm/56 B-34"],
  ["*", 99, 101, 0, 1959, 15, "100 mm DP"],
  ["*", 99, 101, 1960, 2100, 60, "100 mm automatic (AK-100 / Mle 1953 / H/PJ-87)"],
  ["usa", 101, 103, 0, 1939, 9, "4in/50 Mk 9"],
  ["ussr", 101, 103, 0, 1959, 8, "102 mm/60 Pattern 1911"],
  ["britain", 101, 103, 0, 1939, 12, "QF 4in Mk IV/V"],
  ["britain", 101, 103, 1940, 2100, 15, "QF 4in Mk XVI (DP)"],
  ["*", 101, 103, 0, 2100, 10, "102 mm (4in) QF"],
  ["germany", 104, 106, 0, 2100, 15, "10.5 cm SK C/32-33"],
  ["britain", 112, 115, 0, 1959, 14, "QF 4.5in Mk IV"],
  ["britain", 112, 115, 1960, 1969, 20, "4.5in Mk 6"],
  ["britain", 112, 115, 1970, 2100, 25, "4.5in Mk 8"],
  ["*", 119, 121, 0, 2100, 10, "12 cm / QF 4.7in"],
  // ---- 127 mm
  ["japan", 126, 128, 1933, 1938, 11, "12.7 cm/40 Type 89"],
  ["japan", 126, 128, 0, 1949, 10, "12.7 cm/50 Type 3"],
  ["japan", 126, 128, 1950, 1959, 15, "5in/38 Mk 12 (ex-US)"],
  ["germany", 126, 128, 0, 1949, 12, "12.7 cm SK C/34"],
  ["germany", 126, 128, 1950, 1959, 15, "5in/38 Mk 12 (ex-US)"],
  ["*", 126, 128, 0, 1949, 15, "5in/38 Mk 12"],
  ["*", 126, 128, 1950, 2100, 20, "5in/54 Mk 42 / Mk 45"],
  // ---- 130 - 133 mm
  ["ussr", 129, 131, 0, 1929, 6, "130 mm/55 Pattern 1913"],
  ["ussr", 129, 131, 1930, 1949, 10, "130 mm/50 B-13"],
  ["ussr", 129, 131, 1950, 1969, 12, "130 mm/50 B-2-LM"],
  ["ussr", 129, 131, 1970, 2100, 40, "AK-130 130 mm/70"],
  ["china", 129, 131, 0, 1959, 10, "130 mm B-13 (Soviet type)"],
  ["china", 129, 131, 1960, 1979, 17, "130 mm/58 (Type 051)"],
  ["china", 129, 131, 1980, 2100, 40, "H/PJ-38 130 mm"],
  ["*", 129, 131, 0, 2100, 12, "130 mm"],
  ["britain", 132, 134, 0, 2100, 9, "QF 5.25in Mk I"],
  // ---- 140 - 155 mm
  ["*", 139, 141, 0, 2100, 6, "14 cm/50 41st Year Type"],
  ["*", 149, 151, 0, 2100, 7, "15 cm SK C/25 / Tbts KC/36"],
  ["usa", 151, 153, 0, 1934, 7, "6in/53 Mk 12"],
  ["usa", 151, 153, 1935, 1944, 8, "6in/47 Mk 16"],
  ["usa", 151, 153, 1945, 2100, 10, "6in/47 DP Mk 16 (rapid fire)"],
  ["britain", 151, 153, 0, 1925, 6, "BL 6in Mk XII"],
  ["britain", 151, 153, 1926, 1950, 7.5, "BL 6in Mk XXIII"],
  ["britain", 151, 153, 1951, 2100, 12, "6in/50 Mk N5 (DP)"],
  ["china", 151, 153, 0, 1920, 5, "6in/50 Armstrong"],
  ["china", 151, 153, 1921, 2100, 7.5, "6in/50 Mk XXIII"],
  ["ussr", 151, 153, 0, 2100, 7.5, "152 mm/57 B-38"],
  ["japan", 151, 153, 0, 2100, 6, "15.2 cm/60 41st Year Type"],
  ["*", 151, 153, 0, 2100, 7, "152 mm"],
  ["japan", 154, 156, 0, 1950, 5, "15.5 cm/60 3rd Year Type"],
  ["*", 154, 156, 1990, 2100, 10, "155 mm AGS"],
  ["*", 179, 181, 0, 2100, 4.5, "180 mm/57 B-1-P"],
  // ---- 203 mm
  ["usa", 202, 204, 0, 1946, 3.5, "8in/55 Mk 12"],
  ["usa", 202, 204, 1947, 2100, 8, "8in/55 Mk 16 (rapid fire)"],
  ["*", 202, 204, 0, 2100, 4, "20 cm / 20.3 cm heavy-cruiser gun"],
  // ---- battleship rifles (305 - 460 mm): the real sustained rate of fire per barrel
  ["china", 304, 306, 0, 1900, 1.3, "30.5 cm/20 Krupp"],
  ["ussr", 304, 306, 0, 2100, 2.3, "305 mm/52 Obukhov Pattern 1907"],
  ["*", 304, 306, 0, 2100, 2.0, "12in/50 Mk 8"],
  ["britain", 380, 382, 0, 2100, 2.0, "15in/42 BL Mk I"],
  ["germany", 379, 381, 0, 2100, 2.4, "38 cm SK C/34"],
  ["usa", 405, 407, 0, 2100, 2.0, "16in/50 Mk 7"],
  ["*", 405, 407, 0, 2100, 2.0, "16in gun"],
  ["japan", 459, 461, 0, 2100, 1.6, "46 cm/45 Type 94"],
  ["*", 355, 357, 0, 2100, 1.8, "14in gun"]
];

/** { rof (rounds per minute per barrel), model } of the real gun a hull of this nation / year carried in this calibre, or null. */
export function realGun(cal, year, nation) {
  for (const r of R) {
    if ((r[0] === "*" || r[0] === nation) && cal >= r[1] && cal <= r[2] && year >= r[3] && year <= r[4]) return { rof: r[5], model: r[6] };
  }
  return null;
}
