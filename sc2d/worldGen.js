// =========================================================================
// worldGen.js — Gerador Procedural Determinístico (Node.js + Navegador)
// =========================================================================

const WORLD_CONFIG = {
  size: 3200,          // Limite fixo da cidade (3200x3200 px) — nunca fica infinito
  territoryCount: 26,  // Quantidade de bairros orgânicos
  roadHalfWidth: 34,   // Largura das avenidas entre territórios
  alleyGap: 26         // Espaço entre prédios para o jogador passar
};

// Gerador pseudoaleatório determinístico (mesma Seed = mesma cidade sempre)
function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Recorte de polígono por semiplano (Sutherland-Hodgman) -> cria polígonos Voronoi exatos
function clipPolygon(poly, mx, my, nx, ny) {
  const out = [];
  const len = poly.length;
  for (let i = 0; i < len; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % len];
    const da = (a.x - mx) * nx + (a.y - my) * ny;
    const db = (b.x - mx) * nx + (b.y - my) * ny;

    if (da >= 0 && db >= 0) {
      out.push(b);
    } else if (da >= 0 && db < 0) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    } else if (da < 0 && db >= 0) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      out.push(b);
    }
  }
  return out;
}

function polygonCentroid(poly) {
  let area = 0, cx = 0, cy = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p1 = poly[i];
    const p2 = poly[(i + 1) % n];
    const cross = p1.x * p2.y - p2.x * p1.y;
    area += cross;
    cx += (p1.x + p2.x) * cross;
    cy += (p1.y + p2.y) * cross;
  }
  area *= 0.5;
  if (Math.abs(area) < 1e-4) {
    let sx = 0, sy = 0;
    for (const p of poly) { sx += p.x; sy += p.y; }
    return { x: sx / Math.max(1, n), y: sy / Math.max(1, n), area: 0 };
  }
  return { x: cx / (6 * area), y: cy / (6 * area), area: Math.abs(area) };
}

function buildVoronoiCells(sites, size) {
  const cells = [];
  for (let i = 0; i < sites.length; i++) {
    let poly = [
      { x: 0, y: 0 },
      { x: size, y: 0 },
      { x: size, y: size },
      { x: 0, y: size }
    ];
    const si = sites[i];
    for (let j = 0; j < sites.length; j++) {
      if (i === j) continue;
      const sj = sites[j];
      const mx = (si.x + sj.x) * 0.5;
      const my = (si.y + sj.y) * 0.5;
      poly = clipPolygon(poly, mx, my, si.x - sj.x, si.y - sj.y);
      if (poly.length < 3) break;
    }
    cells.push(poly);
  }
  return cells;
}

function shrinkPolygon(poly, cx, cy, insetPx) {
  return poly.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const dist = Math.hypot(dx, dy) || 1;
    const shift = Math.min(insetPx, dist * 0.35);
    const scale = (dist - shift) / dist;
    return { x: cx + dx * scale, y: cy + dy * scale };
  });
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const hit = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function rectInsidePoly(r, poly, pad) {
  const pts = [
    { x: r.x - pad, y: r.y - pad },
    { x: r.x + r.w + pad, y: r.y - pad },
    { x: r.x + r.w + pad, y: r.y + r.h + pad },
    { x: r.x - pad, y: r.y + r.h + pad },
    { x: r.x + r.w * 0.5, y: r.y + r.h * 0.5 }
  ];
  for (const p of pts) {
    if (!pointInPoly(p.x, p.y, poly)) return false;
  }
  return true;
}

function rectsOverlap(a, b, gap) {
  return !(
    a.x + a.w + gap <= b.x ||
    a.x >= b.x + b.w + gap ||
    a.y + a.h + gap <= b.y ||
    a.y >= b.y + b.h + gap
  );
}

// Raycast 2D: segmento (x1,y1)->(x2,y2) contra retângulo (prédio)
function segmentRectHit(x1, y1, x2, y2, r) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < r.x || x1 > r.x + r.w) return null;
  } else {
    let tx1 = (r.x - x1) / dx;
    let tx2 = (r.x + r.w - x1) / dx;
    if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < r.y || y1 > r.y + r.h) return null;
  } else {
    let ty1 = (r.y - y1) / dy;
    let ty2 = (r.y + r.h - y1) / dy;
    if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
    tmin = Math.max(tmin, ty1);
    tmax = Math.min(tmax, ty2);
    if (tmin > tmax) return null;
  }

  return tmin;
}

// Raycast 2D: segmento contra círculo (jogador)
function segmentCircleHit(x1, y1, x2, y2, cx, cy, radius) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const fx = x1 - cx;
  const fy = y1 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-8) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  if (c <= 0) return 0;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t >= 0 && t <= 1) return t;
  return null;
}

const DISTRICT_PREFIX = [
  "Grove", "Idle", "El", "East", "Verona", "Willow", "Ocean", "Market",
  "Temple", "Vine", "Rodeo", "Docks", "Jefferson", "Ganton", "Glen", "Las",
  "Santa", "Downtown", "Harbor", "South", "Mulholland", "Commerce", "Flint", "Red"
];
const DISTRICT_SUFFIX = [
  "Heights", "Flats", "Block", "Yard", "Corner", "Plaza", "District",
  "Side", "Strip", "Park", "Square", "Row", "Gardens", "Crossing"
];

function generateWorld(seedString) {
  const rng = mulberry32(hashSeed(seedString));
  const size = WORLD_CONFIG.size;
  const count = WORLD_CONFIG.territoryCount;

  // 1. Espalha pontos iniciais orgânicos
  let sites = [];
  const margin = 160;
  for (let i = 0; i < count; i++) {
    sites.push({
      x: margin + rng() * (size - margin * 2),
      y: margin + rng() * (size - margin * 2)
    });
  }

  // 2. Relaxamento de Lloyd (2 passadas) -> bairros orgânicos bem proporcionados
  let cells = buildVoronoiCells(sites, size);
  for (let pass = 0; pass < 2; pass++) {
    sites = cells.map((poly, idx) => {
      if (poly.length < 3) return sites[idx];
      const c = polygonCentroid(poly);
      return {
        x: Math.max(120, Math.min(size - 120, c.x)),
        y: Math.max(120, Math.min(size - 120, c.y))
      };
    });
    cells = buildVoronoiCells(sites, size);
  }

  const territories = [];
  const buildings = [];
  const shops = [];
  const usedNames = new Set();

  for (let i = 0; i < cells.length; i++) {
    const poly = cells[i];
    if (poly.length < 3) continue;
    const center = polygonCentroid(poly);

    // Define zona pela distância do centro da cidade (Comercial no miolo, Industrial nas bordas)
    const distFromCenter = Math.hypot(center.x - size * 0.5, center.y - size * 0.5);
    let zone = "residential";
    if (distFromCenter < size * 0.24) {
      zone = rng() < 0.72 ? "commercial" : "residential";
    } else if (distFromCenter > size * 0.42) {
      zone = rng() < 0.55 ? "industrial" : "residential";
    } else {
      const r = rng();
      zone = r < 0.28 ? "commercial" : r < 0.52 ? "industrial" : "residential";
    }

    // Nome único para o bairro
    let name = "";
    for (let tries = 0; tries < 20; tries++) {
      const candidate =
        DISTRICT_PREFIX[Math.floor(rng() * DISTRICT_PREFIX.length)] + " " +
        DISTRICT_SUFFIX[Math.floor(rng() * DISTRICT_SUFFIX.length)];
      if (!usedNames.has(candidate)) {
        name = candidate;
        usedNames.add(candidate);
        break;
      }
    }
    if (!name) name = "Sector " + (i + 1);

    const innerPoly = shrinkPolygon(poly, center.x, center.y, WORLD_CONFIG.roadHalfWidth);

    // Bounding box do polígono interno para espalhar prédios
    let minX = size, minY = size, maxX = 0, maxY = 0;
    for (const p of innerPoly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    const income = zone === "industrial" ? 35 : zone === "commercial" ? 25 : 15;
    const localBuildings = [];
    let hasShopHere = false;

    const attempts = zone === "residential" ? 34 : zone === "commercial" ? 24 : 18;
    const maxBuildings = zone === "residential" ? 9 : zone === "commercial" ? 6 : 4;

    for (let a = 0; a < attempts && localBuildings.length < maxBuildings; a++) {
      let w, h, kind;
      if (zone === "industrial") {
        w = 115 + Math.floor(rng() * 85);
        h = 90 + Math.floor(rng() * 75);
        kind = "industry";
      } else if (zone === "commercial") {
        if (!hasShopHere && a >= 2) {
          w = 95;
          h = 75;
          kind = "shop";
        } else {
          w = 85 + Math.floor(rng() * 75);
          h = 75 + Math.floor(rng() * 65);
          kind = "commercial";
        }
      } else {
        // Residencial: mistura casas menores e blocos de apartamentos
        const isApt = rng() < 0.28;
        w = isApt ? 95 + Math.floor(rng() * 45) : 55 + Math.floor(rng() * 38);
        h = isApt ? 75 + Math.floor(rng() * 40) : 50 + Math.floor(rng() * 35);
        kind = isApt ? "apartment" : "house";
      }

      const x = Math.floor(minX + rng() * Math.max(1, maxX - minX - w));
      const y = Math.floor(minY + rng() * Math.max(1, maxY - minY - h));
      const rect = { x, y, w, h, kind, territoryId: i };

      // Garante espaço livre bem no ponto central do bairro (ponto de captura)
      const distToCenter = Math.hypot(x + w * 0.5 - center.x, y + h * 0.5 - center.y);
      if (distToCenter < 75) continue;

      if (!rectInsidePoly(rect, innerPoly, 10)) continue;

      let overlaps = false;
      for (const b of localBuildings) {
        if (rectsOverlap(rect, b, WORLD_CONFIG.alleyGap)) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      localBuildings.push(rect);
      buildings.push(rect);

      if (kind === "shop") {
        hasShopHere = true;
        shops.push({
          id: shops.length,
          territoryId: i,
          name: "Ammu-Street (" + name + ")",
          x: x + w * 0.5,
          y: y + h * 0.5,
          w,
          h
        });
      }
    }

    territories.push({
      id: i,
      name,
      zone,
      income,
      site: sites[i],
      center: { x: Math.round(center.x), y: Math.round(center.y) },
      poly: poly.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      innerPoly: innerPoly.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
    });
  }

  return { seed: seedString, size, territories, buildings, shops };
}

// Como o mapa é Voronoi exato, descobrir o território de (x,y) é só achar o site mais próximo!
function getTerritoryAt(world, x, y) {
  let best = null;
  let bestD2 = Infinity;
  for (const t of world.territories) {
    const dx = x - t.site.x;
    const dy = y - t.site.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = t;
    }
  }
  return best;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    WORLD_CONFIG,
    generateWorld,
    getTerritoryAt,
    pointInPoly,
    segmentRectHit,
    segmentCircleHit
  };
} else {
  window.SCWorld = {
    WORLD_CONFIG,
    generateWorld,
    getTerritoryAt,
    pointInPoly,
    segmentRectHit,
    segmentCircleHit
  };
}
