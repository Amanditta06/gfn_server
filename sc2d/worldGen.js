// =========================================================================
// sc2d/worldGen.js — Gerador Procedural Determinístico (Node.js + Navegador)
// =========================================================================

const WORLD_CONFIG = {
  size: 3800,          // Limite fixo da cidade (3800x3800 px)
  territoryCount: 24,  // Quantidade de bairros orgânicos
  roadHalfWidth: 64,   // Avenidas largas (128 px de largura total)
  alleyGap: 32         // Espaço entre prédios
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
    const shift = Math.min(insetPx, dist * 0.38);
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
  const margin = 220;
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
        x: Math.max(180, Math.min(size - 180, c.x)),
        y: Math.max(180, Math.min(size - 180, c.y))
      };
    });
    cells = buildVoronoiCells(sites, size);
  }

  // Bairro mais central vira Delegacia de Polícia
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
  const pharmacies = [];
  const parkings = [];
  const houses = [];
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
      zone = rng() < 0.52 ? "industrial" : "residential";
    } else {
      const r = rng();
      zone = r < 0.30 ? "commercial" : r < 0.52 ? "industrial" : "residential";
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

    // 1. Delegacia + Estacionamento da Delegacia
    if (isPoliceDistrict) {
      const sw = 186;
      const sh = 128;
      const sx = Math.round(center.x - sw * 0.5);
      const sy = Math.round(center.y - sh * 0.5 - 44);
      const wt = 14;
      const doorW = 64;
      const sideWallW = Math.floor((sw - doorW) * 0.5);

      buildings.push(
        { x: sx, y: sy, w: sw, h: wt, kind: "police_wall", territoryId: i },
        { x: sx, y: sy, w: wt, h: sh, kind: "police_wall", territoryId: i },
        { x: sx + sw - wt, y: sy, w: wt, h: sh, kind: "police_wall", territoryId: i },
        { x: sx, y: sy + sh - wt, w: sideWallW, h: wt, kind: "police_wall", territoryId: i },
        { x: sx + sw - sideWallW, y: sy + sh - wt, w: sideWallW, h: wt, kind: "police_wall", territoryId: i }
      );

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
        interior: { x: sx + wt, y: sy + wt, w: sw - wt * 2, h: sh - wt * 2 }
      };

      const pw = 172;
      const ph = 70;
      const px = Math.round(center.x - pw * 0.5);
      const py = sy + sh + 26;

      parkings.push({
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
      });

      localBlocked.push({
        x: Math.min(sx, px) - 26,
        y: sy - 22,
        w: Math.max(sw, pw) + 52,
        h: (py + ph - sy) + 48
      });
    } else {
      // 2. Estacionamento público nos bairros
      if (i % 2 === 0 || zone === "commercial") {
        for (let pa = 0; pa < 18; pa++) {
          const pw = 132;
          const ph = 64;
          const px = Math.floor(minX + rng() * Math.max(1, maxX - minX - pw));
          const py = Math.floor(minY + rng() * Math.max(1, maxY - minY - ph));
          const lotRect = { x: px, y: py, w: pw, h: ph };

          const distToCenter = Math.hypot(px + pw * 0.5 - center.x, py + ph * 0.5 - center.y);
          if (distToCenter < 72) continue;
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
    let hasPharmacyHere = false;

    const attempts = isPoliceDistrict ? 12 : zone === "residential" ? 36 : zone === "commercial" ? 30 : 20;
    const maxBuildings = isPoliceDistrict ? 2 : zone === "residential" ? 9 : zone === "commercial" ? 7 : 4;
    let builtCount = 0;

    for (let a = 0; a < attempts && builtCount < maxBuildings; a++) {
      let w, h, kind;

      if (isPoliceDistrict) {
        if (!hasPharmacyHere) {
          w = 92; h = 70; kind = "pharmacy";
        } else {
          w = 72 + Math.floor(rng() * 35);
          h = 62 + Math.floor(rng() * 30);
          kind = "commercial";
        }
      } else if (zone === "industrial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 1) {
          w = 120; h = 82; kind = "dealership";
        } else {
          w = 115 + Math.floor(rng() * 80);
          h = 90 + Math.floor(rng() * 70);
          kind = "industry";
        }
      } else if (zone === "commercial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 0) {
          w = 120; h = 82; kind = "dealership";
        } else if (!hasPharmacyHere && pharmacies.length < 6 && a === 1) {
          w = 94; h = 72; kind = "pharmacy";
        } else if (!hasShopHere && a >= 2) {
          w = 96; h = 76; kind = "shop";
        } else {
          w = 84 + Math.floor(rng() * 72);
          h = 74 + Math.floor(rng() * 62);
          kind = "commercial";
        }
      } else {
        // Residencial: Farmácia de bairro (ocasional) + Casas alugáveis + Prédios
        if (!hasPharmacyHere && pharmacies.length < 6 && i % 3 === 1 && a === 0) {
          w = 90; h = 68; kind = "pharmacy";
        } else {
          const isApt = rng() < 0.24;
          w = isApt ? 94 + Math.floor(rng() * 42) : 60 + Math.floor(rng() * 34);
          h = isApt ? 74 + Math.floor(rng() * 38) : 54 + Math.floor(rng() * 30);
          kind = isApt ? "apartment" : "house";
        }
      }

      const x = Math.floor(minX + rng() * Math.max(1, maxX - minX - w));
      const y = Math.floor(minY + rng() * Math.max(1, maxY - minY - h));
      const rect = { x, y, w, h, kind, territoryId: i };

      const distToCenter = Math.hypot(x + w * 0.5 - center.x, y + h * 0.5 - center.y);
      if (!isPoliceDistrict && distToCenter < 76) continue;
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

      if (kind === "house") {
        const houseId = "h_" + houses.length;
        const rentPrice = 300 + Math.round(((w * h) - 3000) / 1500) * 50;
        const safeRent = Math.max(300, Math.min(550, rentPrice));
        rect.houseId = houseId;
        rect.rentPrice = safeRent;
        houses.push({
          id: houseId,
          territoryId: i,
          districtName: name,
          x,
          y,
          w,
          h,
          cx: x + w * 0.5,
          cy: y + h * 0.5,
          rentPrice: safeRent
        });
      } else if (kind === "shop") {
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
      } else if (kind === "pharmacy") {
        hasPharmacyHere = true;
        pharmacies.push({
          id: pharmacies.length,
          territoryId: i,
          name: "Farmácia (" + name + ")",
          x: x + w * 0.5,
          y: y + h * 0.5,
          w,
          h
        });
      }

      buildings.push(rect);
      builtCount++;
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
    pharmacies,
    parkings,
    houses,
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
