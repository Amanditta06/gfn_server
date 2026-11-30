// =========================================================================
// sc2d/worldGen.js — Gerador Procedural Determinístico (Node.js + Navegador)
// =========================================================================

const WORLD_CONFIG = {
  size: 3200,          // Limite fixo da cidade (3200x3200 px)
  territoryCount: 24,  // Quantidade de bairros orgânicos
  roadHalfWidth: 34,   // Largura das avenidas entre territórios
  alleyGap: 26         // Espaço mínimo entre prédios
};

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

function pointInRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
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

  let sites = [];
  const margin = 170;
  for (let i = 0; i < count; i++) {
    sites.push({
      x: margin + rng() * (size - margin * 2),
      y: margin + rng() * (size - margin * 2)
    });
  }

  let cells = buildVoronoiCells(sites, size);
  for (let pass = 0; pass < 2; pass++) {
    sites = cells.map((poly, idx) => {
      if (poly.length < 3) return sites[idx];
      const c = polygonCentroid(poly);
      return {
        x: Math.max(130, Math.min(size - 130, c.x)),
        y: Math.max(130, Math.min(size - 130, c.y))
      };
    });
    cells = buildVoronoiCells(sites, size);
  }

  // Encontra o bairro mais central para colocar a Delegacia de Polícia
  let policeCellIdx = 0;
  let bestCenterDist = Infinity;
  const cellCentroids = cells.map((poly) => polygonCentroid(poly));
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].length < 3) continue;
    const d = Math.hypot(cellCentroids[i].x - size * 0.5, cellCentroids[i].y - size * 0.5);
    if (d < bestCenterDist) {
      bestCenterDist = d;
      policeCellIdx = i;
    }
  }

  const territories = [];
  const buildings = [];
  const shops = [];
  const dealerships = [];
  const parkings = [];
  let policeStation = null;
  const usedNames = new Set();

  for (let i = 0; i < cells.length; i++) {
    const poly = cells[i];
    if (poly.length < 3) continue;
    const center = cellCentroids[i];
    const isPoliceDistrict = i === policeCellIdx;

    const distFromCenter = Math.hypot(center.x - size * 0.5, center.y - size * 0.5);
    let zone = "residential";
    if (isPoliceDistrict) {
      zone = "civic";
    } else if (distFromCenter < size * 0.27) {
      zone = rng() < 0.72 ? "commercial" : "residential";
    } else if (distFromCenter > size * 0.42) {
      zone = rng() < 0.55 ? "industrial" : "residential";
    } else {
      const r = rng();
      zone = r < 0.30 ? "commercial" : r < 0.54 ? "industrial" : "residential";
    }

    let name = "";
    if (isPoliceDistrict) {
      name = "Central Police HQ";
    } else {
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
    }

    const innerPoly = shrinkPolygon(poly, center.x, center.y, WORLD_CONFIG.roadHalfWidth);

    let minX = size, minY = size, maxX = 0, maxY = 0;
    for (const p of innerPoly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    const income = zone === "civic" ? 0 : zone === "industrial" ? 35 : zone === "commercial" ? 25 : 15;
    const localBlocked = [];

    // 1. Delegacia de Polícia com interior acessível + estacionamentinho bem na frente
    if (isPoliceDistrict) {
      const sw = 180;
      const sh = 124;
      const sx = Math.round(center.x - sw * 0.5);
      const sy = Math.round(center.y - sh * 0.5 - 38);
      const wt = 14;
      const doorW = 60;
      const sideWallW = Math.floor((sw - doorW) * 0.5);

      const wallTop = { x: sx, y: sy, w: sw, h: wt, kind: "police_wall", territoryId: i };
      const wallLeft = { x: sx, y: sy, w: wt, h: sh, kind: "police_wall", territoryId: i };
      const wallRight = { x: sx + sw - wt, y: sy, w: wt, h: sh, kind: "police_wall", territoryId: i };
      const wallBotL = { x: sx, y: sy + sh - wt, w: sideWallW, h: wt, kind: "police_wall", territoryId: i };
      const wallBotR = { x: sx + sw - sideWallW, y: sy + sh - wt, w: sideWallW, h: wt, kind: "police_wall", territoryId: i };

      buildings.push(wallTop, wallLeft, wallRight, wallBotL, wallBotR);

      policeStation = {
        territoryId: i,
        name: "Delegacia Central (DP)",
        x: sx,
        y: sy,
        w: sw,
        h: sh,
        doorX: sx + sideWallW,
        doorY: sy + sh - wt,
        doorW,
        interior: {
          x: sx + wt,
          y: sy + wt,
          w: sw - wt * 2,
          h: sh - wt * 2
        }
      };

      // Estacionamentinho bem na frente da entrada sul da delegacia
      const pw = 160;
      const ph = 64;
      const px = Math.round(center.x - pw * 0.5);
      const py = sy + sh + 22;

      const policeLot = {
        id: parkings.length,
        territoryId: i,
        name: "Estacionamento da Delegacia",
        x: px,
        y: py,
        w: pw,
        h: ph,
        cx: px + pw * 0.5,
        cy: py + ph * 0.5,
        spawnX: px + pw * 0.5,
        spawnY: py + ph * 0.5,
        spawnAngle: 0,
        isPoliceParking: true
      };
      parkings.push(policeLot);

      // Reserva espaço livre em volta do complexo inteiro (delegacia + estacionamento)
      localBlocked.push({
        x: Math.min(sx, px) - 24,
        y: sy - 20,
        w: Math.max(sw, pw) + 48,
        h: (py + ph - sy) + 46
      });
    } else {
      // 2. Tenta colocar 1 estacionamento público em ~50% dos bairros
      if (i % 2 === 0 || zone === "commercial") {
        for (let pa = 0; pa < 16; pa++) {
          const pw = 122;
          const ph = 58;
          const px = Math.floor(minX + rng() * Math.max(1, maxX - minX - pw));
          const py = Math.floor(minY + rng() * Math.max(1, maxY - minY - ph));
          const lotRect = { x: px, y: py, w: pw, h: ph };

          const distToCenter = Math.hypot(px + pw * 0.5 - center.x, py + ph * 0.5 - center.y);
          if (distToCenter < 70) continue;
          if (!rectInsidePoly(lotRect, innerPoly, 14)) continue;

          localBlocked.push(lotRect);
          parkings.push({
            id: parkings.length,
            territoryId: i,
            name: "Estacionamento (" + name + ")",
            x: px,
            y: py,
            w: pw,
            h: ph,
            cx: px + pw * 0.5,
            cy: py + ph * 0.5,
            spawnX: px + pw * 0.5,
            spawnY: py + ph * 0.5,
            spawnAngle: 0,
            isPoliceParking: false
          });
          break;
        }
      }
    }

    let hasShopHere = false;
    let hasDealerHere = false;
    const attempts = isPoliceDistrict ? 10 : zone === "residential" ? 30 : zone === "commercial" ? 26 : 18;
    const maxBuildings = isPoliceDistrict ? 2 : zone === "residential" ? 8 : zone === "commercial" ? 6 : 4;
    let builtCount = 0;

    for (let a = 0; a < attempts && builtCount < maxBuildings; a++) {
      let w, h, kind;
      if (isPoliceDistrict) {
        w = 70 + Math.floor(rng() * 35);
        h = 60 + Math.floor(rng() * 30);
        kind = "commercial";
      } else if (zone === "industrial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 1) {
          w = 118;
          h = 80;
          kind = "dealership";
        } else {
          w = 110 + Math.floor(rng() * 80);
          h = 85 + Math.floor(rng() * 70);
          kind = "industry";
        }
      } else if (zone === "commercial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 0) {
          w = 118;
          h = 80;
          kind = "dealership";
        } else if (!hasShopHere && a >= 1) {
          w = 95;
          h = 74;
          kind = "shop";
        } else {
          w = 82 + Math.floor(rng() * 70);
          h = 72 + Math.floor(rng() * 60);
          kind = "commercial";
        }
      } else {
        const isApt = rng() < 0.28;
        w = isApt ? 92 + Math.floor(rng() * 42) : 55 + Math.floor(rng() * 36);
        h = isApt ? 72 + Math.floor(rng() * 38) : 50 + Math.floor(rng() * 34);
        kind = isApt ? "apartment" : "house";
      }

      const x = Math.floor(minX + rng() * Math.max(1, maxX - minX - w));
      const y = Math.floor(minY + rng() * Math.max(1, maxY - minY - h));
      const rect = { x, y, w, h, kind, territoryId: i };

      const distToCenter = Math.hypot(x + w * 0.5 - center.x, y + h * 0.5 - center.y);
      if (!isPoliceDistrict && distToCenter < 75) continue;
      if (!rectInsidePoly(rect, innerPoly, 12)) continue;

      let overlaps = false;
      for (const b of localBlocked) {
        if (rectsOverlap(rect, b, WORLD_CONFIG.alleyGap)) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      localBlocked.push(rect);
      buildings.push(rect);
      builtCount++;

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
      } else if (kind === "dealership") {
        hasDealerHere = true;
        dealerships.push({
          id: dealerships.length,
          territoryId: i,
          name: "Auto Motors (" + name + ")",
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
      isCivic: isPoliceDistrict,
      income,
      site: sites[i],
      center: { x: Math.round(center.x), y: Math.round(center.y) },
      poly: poly.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      innerPoly: innerPoly.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
    });
  }

  return {
    seed: seedString,
    size,
    territories,
    buildings,
    shops,
    dealerships,
    parkings,
    policeStation
  };
}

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

globalThis.SCWorld = {
  WORLD_CONFIG,
  generateWorld,
  getTerritoryAt,
  pointInPoly,
  pointInRect,
  segmentRectHit,
  segmentCircleHit
};
