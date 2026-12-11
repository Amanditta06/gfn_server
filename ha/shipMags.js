// =========================================================================
// ha/shipMags.js — HEAVY AIR Naval: magazines ("pentes") of the automatic weapons. Pure data, shared by the server (fire control) and the client (unit circles).
// A mount of calibre < 76 mm holds a limited number of READY rounds (belt / drum / clip rack / ready box). When the last one is fired the gun must be reloaded
// (the circle turns red, a yellow sweep shows the reload). Guns of 76 mm and above are fed from the magazine below by hoists: single-shot guns (<= 60 rpm per barrel) have no magazine at all, only their firing cycle (the circle turns red while they reload); automatic guns (> 60 rpm per barrel) have a finite ready drum.  Numbers are approximate real values (rounds PER BARREL unless "perMount").
//   cal: [rounds per barrel, reload seconds]
// =========================================================================
const PER_BARREL = {
  7.7:  [250, 4.0],     // .303 Vickers K / Lewis: pan or belt
  12.7: [200, 6.0],     // M2HB / DShK: 200-250 round belt box
  14.5: [150, 7.0],     // KPV belt box
  20:   [60, 4.5],      // Oerlikon: 60-round drum   (4 barrel Flakvierling / Hispano: 20-round mags, see below)
  25:   [15, 3.0],      // Type 96: 15-round box     (modern 25 mm: see below)
  30:   [250, 8.0],     // AK-230 / twin 30 mm: belt feed
  37:   [40, 5.0],      // 5-round clips from a ready rack of 8 clips
  40:   [40, 5.0],      // Bofors: 4-round clips, ready rack of 10 clips per barrel
  45:   [30, 5.0],      // 21-K
  57:   [80, 6.0]       // Bofors 57 / AK-725: ready drum
};
/** { mag: ready rounds of the whole mount, reload: seconds } or null for guns fed straight from the magazine (>= 76 mm) */
// anti-aircraft guns of 76 mm and above: ready-service rings next to the mount, per barrel [rounds, reload s]
const AA_HEAVY = [[76, 20, 8.0], [88, 16, 8.0], [105, 14, 9.0], [130, 10, 10.0], [999, 8, 10.0]];
export function magOf(m, year = 1940) {
  const cal = m.cal, bar = Math.max(1, m.barrels || 1);
  // SINGLE-SHOT guns (one round per barrel per firing cycle, <= 60 rpm per barrel: every big gun, the dual-purpose 5"/38, old 3"/47 mm ...) have NO magazine:
  // the unit circle goes fully red while the gun reloads and green again when it is ready. Only automatic weapons (> 60 rpm per barrel) have a ready-round magazine.
  const rof = (m.stats && m.stats.rof) || 0;
  if (rof > 0 && rof <= 60) return null;
  if (cal >= 76) {
    if (cal <= 76.5 && year >= 1960) return { mag: 80, reload: 10.0 };                     // OTO Melara 76/62 Compact: 80-round ready drum (any battery)
    if (m.group === "aa") { const r = AA_HEAVY.find((q) => cal <= q[0]); return { mag: r[1] * bar, reload: r[2] }; }
    // fast-firing automatic MAIN / SECONDARY guns (> 60 rpm per barrel): finite ready rounds in the drum / hoist ring, then a reload.
    if (rof >= 12) return { mag: Math.round(Math.max(12, Math.min(60, rof)) * bar), reload: Math.round((6 + cal / 25) * 10) / 10 };
    return null;
  }
  if (bar >= 6) {                                              // CIWS gatling mounts (Phalanx 1550, AK-630 2000, Type 730/1130 ~ 1000)
    if (cal <= 20) return { mag: 1550, reload: 14 };
    return { mag: cal <= 30 ? 1500 : 1000, reload: 14 };
  }
  if (cal === 20 && bar >= 4) return { mag: bar * 20, reload: 3.0 };               // Flakvierling 38: 20-round magazines
  if (cal === 25 && year >= 1960) return { mag: Math.max(150, bar * 150), reload: 6.0 };    // Mk38 / 2M-3: 150-round ready box
  let best = null, bd = Infinity;
  for (const k of Object.keys(PER_BARREL)) { const d = Math.abs(Math.log(Number(k) / cal)); if (d < bd) { bd = d; best = PER_BARREL[k]; } }
  return { mag: Math.round(best[0] * bar), reload: best[1] };
}
