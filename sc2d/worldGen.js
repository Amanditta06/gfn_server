// =========================================================================
// sc2d/worldGen.js — Deterministic Procedural 3D Night City Generator
// (Shared by Node.js server & Three.js browser client)
// =========================================================================

const WORLD_CONFIG = {
  size: 3800,          // Fixed city bounds (3800x3800 px)
  territoryCount: 24,  // Organic Voronoi districts
  roadHalfWidth: 64,   // Wide avenues (128 px total width)
  alleyGap: 26,        // Walkable gaps allowing higher building density
  spatialCellSize: 200 // Spatial grid cell size for fast O(1) collision lookups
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

const HOUSE_TINTS = ["#d6c5b3", "#c7b8a1", "#b8c4cc", "#d1bca8", "#c2b0a3", "#cfc8b8"];
const ROOF_TINTS  = ["#7c3f2c", "#5b3a29", "#475569", "#6b3226", "#5c4d3c"];
const APT_TINTS   = ["#475569", "#52525b", "#3f4c5e", "#5b534f", "#3d4856"];
const COMM_TINTS  = ["#334155", "#3f3f46", "#2e3b4e", "#3a4252", "#2c3545"];
const IND_TINTS   = ["#334155", "#3b3f46", "#44403c", "#2d3748"];

function buildSpatialIndex(buildings, size, cellSize) {
  const cols = Math.ceil(size / cellSize);
  const cells = new Array(cols * cols);
  for (let i = 0; i < cells.length; i++) cells[i] = [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const minCx = Math.max(0, Math.floor(b.x / cellSize));
    const maxCx = Math.min(cols - 1, Math.floor((b.x + b.w) / cellSize));
    const minCy = Math.max(0, Math.floor(b.y / cellSize));
    const maxCy = Math.min(cols - 1, Math.floor((b.y + b.h) / cellSize));
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        cells[cy * cols + cx].push(b);
      }
    }
  }
  return { cellSize, cols, cells };
}

function getNearbyBuildings(world, x, y, radius) {
  const grid = world.spatial;
  if (!grid) return world.buildings;
  const cs = grid.cellSize;
  const cols = grid.cols;
  const minCx = Math.max(0, Math.floor((x - radius) / cs));
  const maxCx = Math.min(cols - 1, Math.floor((x + radius) / cs));
  const minCy = Math.max(0, Math.floor((y - radius) / cs));
  const maxCy = Math.min(cols - 1, Math.floor((y + radius) / cs));

  const out = [];
  for (let cy = minCy; cy <= maxCy; cy++) {
    const rowOff = cy * cols;
    for (let cx = minCx; cx <= maxCx; cx++) {
      const bucket = grid.cells[rowOff + cx];
      for (let i = 0; i < bucket.length; i++) {
        const b = bucket[i];
        if (out.indexOf(b) === -1) out.push(b);
      }
    }
  }
  return out;
}

function getNearbyStreetlights(world, x, y, radius) {
  const out = [];
  const r2 = radius * radius;
  const lamps = world.streetlights || [];
  for (let i = 0; i < lamps.length; i++) {
    const l = lamps[i];
    const dx = l.x - x;
    const dy = l.y - y;
    if (dx * dx + dy * dy <= r2) out.push(l);
  }
  return out;
}

function generateWorld(seedString) {
  const rng = mulberry32(hashSeed(seedString));
  const size = WORLD_CONFIG.size;
  const count = WORLD_CONFIG.territoryCount;
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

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

  // Pick the most central district for Central Police HQ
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
  const gasStations = [];
  const mechanics = [];
  const parkings = [];
  const houses = [];
  const streetlights = [];
  let policeStation = null;
  let nextGroupId = 1;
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
      zone = rng() < 0.74 ? "commercial" : "residential";
    } else if (distFromCenter > size * 0.42) {
      zone = rng() < 0.52 ? "industrial" : "residential";
    } else {
      const r = rng();
      zone = r < 0.30 ? "commercial" : r < 0.54 ? "industrial" : "residential";
    }

    let name = "";
    if (isPoliceDistrict) {
      name = "Central Police HQ";
    } else {
      for (let tries = 0; tries < 20; tries++) {
        const candidate = pick(DISTRICT_PREFIX) + " " + pick(DISTRICT_SUFFIX);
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

    const canPlace = (rect, gap, skipCenterCheck) => {
      if (!skipCenterCheck) {
        const distToCenter = Math.hypot(rect.x + rect.w * 0.5 - center.x, rect.y + rect.h * 0.5 - center.y);
        if (distToCenter < 68) return false;
      }
      if (!rectInsidePoly(rect, innerPoly, 10)) return false;
      for (let k = 0; k < localBlocked.length; k++) {
        if (rectsOverlap(rect, localBlocked[k], gap)) return false;
      }
      return true;
    };

    // Helper: place a POI with a clear open driving pad in front (Gas Station / Mechanic)
    const tryPlaceDriveInPOI = (kind, bldgW, bldgH, padDepth, tries) => {
      const totalH = bldgH + padDepth;
      for (let t = 0; t < tries; t++) {
        const x = Math.floor(minX + rng() * Math.max(1, maxX - minX - bldgW));
        const y = Math.floor(minY + rng() * Math.max(1, maxY - minY - totalH));
        const combined = { x, y, w: bldgW, h: totalH };
        if (!canPlace(combined, 20, isPoliceDistrict)) continue;

        const bRect = {
          x,
          y,
          w: bldgW,
          h: bldgH,
          height: kind === "gas_station" ? 42 : 48,
          kind,
          roofStyle: kind === "gas_station" ? "canopy" : "flat",
          roofDetail: kind === "gas_station" ? "fuel_sign" : "garage_sign",
          tint: kind === "gas_station" ? "#b91c1c" : "#ea580c",
          territoryId: i
        };

        const padRect = {
          x,
          y: y + bldgH,
          w: bldgW,
          h: padDepth,
          cx: x + bldgW * 0.5,
          cy: y + bldgH + padDepth * 0.5
        };

        localBlocked.push(combined);
        buildings.push(bRect);
        return { bRect, padRect };
      }
      return null;
    };

    // 1. Police HQ + Patrol Parking Lot
    if (isPoliceDistrict) {
      const sw = 186;
      const sh = 128;
      const sx = Math.round(center.x - sw * 0.5);
      const sy = Math.round(center.y - sh * 0.5 - 46);
      const wt = 14;
      const doorW = 64;
      const sideWallW = Math.floor((sw - doorW) * 0.5);

      buildings.push(
        { x: sx, y: sy, w: sw, h: wt, height: 44, kind: "police_wall", territoryId: i },
        { x: sx, y: sy, w: wt, h: sh, height: 44, kind: "police_wall", territoryId: i },
        { x: sx + sw - wt, y: sy, w: wt, h: sh, height: 44, kind: "police_wall", territoryId: i },
        { x: sx, y: sy + sh - wt, w: sideWallW, h: wt, height: 44, kind: "police_wall", territoryId: i },
        { x: sx + sw - sideWallW, y: sy + sh - wt, w: sideWallW, h: wt, height: 44, kind: "police_wall", territoryId: i }
      );

      policeStation = {
        territoryId: i,
        name: "Central Police HQ",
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
        name: "Police HQ Parking",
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
        x: Math.min(sx, px) - 24,
        y: sy - 20,
        w: Math.max(sw, pw) + 48,
        h: (py + ph - sy) + 44
      });

      // Guarantee 1 Gas Station & 1 Mechanic near center/civic if room allows
      const civicGas = tryPlaceDriveInPOI("gas_station", 96, 46, 56, 20);
      if (civicGas) {
        gasStations.push({
          id: gasStations.length,
          territoryId: i,
          districtName: name,
          name: "Metro Fuel (" + name + ")",
          x: civicGas.padRect.cx,
          y: civicGas.padRect.cy,
          bldg: civicGas.bRect,
          pad: civicGas.padRect
        });
      }
    } else {
      // 2. Public Parking Lots
      if (i % 2 === 0 || zone === "commercial") {
        for (let pa = 0; pa < 20; pa++) {
          const pw = 132;
          const ph = 64;
          const px = Math.floor(minX + rng() * Math.max(1, maxX - minX - pw));
          const py = Math.floor(minY + rng() * Math.max(1, maxY - minY - ph));
          const lotRect = { x: px, y: py, w: pw, h: ph };
          if (!canPlace(lotRect, 18, false)) continue;

          localBlocked.push(lotRect);
          parkings.push({
            id: parkings.length,
            territoryId: i,
            name: "Parking (" + name + ")",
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

      // 3. Dedicated Gas Stations (~6 across city) & Mechanic Shops (~5 across city)
      const wantGas = (zone === "commercial" && gasStations.length < 7 && i % 2 === 1) ||
                      (zone === "industrial" && gasStations.length < 7) ||
                      (zone === "residential" && gasStations.length < 6 && i % 4 === 0);
      if (wantGas) {
        const res = tryPlaceDriveInPOI("gas_station", 98, 46, 58, 24);
        if (res) {
          gasStations.push({
            id: gasStations.length,
            territoryId: i,
            districtName: name,
            name: "GFN Fuel (" + name + ")",
            x: res.padRect.cx,
            y: res.padRect.cy,
            bldg: res.bRect,
            pad: res.padRect
          });
        }
      }

      const wantMechanic = (zone === "industrial" && mechanics.length < 6) ||
                           (zone === "commercial" && mechanics.length < 5 && i % 2 === 0);
      if (wantMechanic) {
        const res = tryPlaceDriveInPOI("mechanic", 104, 58, 54, 24);
        if (res) {
          mechanics.push({
            id: mechanics.length,
            territoryId: i,
            districtName: name,
            name: "Street Auto Repair (" + name + ")",
            x: res.padRect.cx,
            y: res.padRect.cy,
            bldg: res.bRect,
            bay: res.padRect
          });
        }
      }
    }

    // 4. Fill districts with Shops, Dealerships, Pharmacies & varied 3D buildings (simple + L/T-shaped)
    let hasShopHere = false;
    let hasDealerHere = false;
    let hasPharmacyHere = false;

    const attempts = isPoliceDistrict ? 16 : zone === "residential" ? 56 : zone === "commercial" ? 48 : 34;
    const maxBuildings = isPoliceDistrict ? 3 : zone === "residential" ? 13 : zone === "commercial" ? 11 : 7;
    let builtCount = 0;

    for (let a = 0; a < attempts && builtCount < maxBuildings; a++) {
      let w, h, kind, height, roofStyle = "flat", roofDetail = "none", tint = "#475569", roofTint = "#5b3a29";
      let tiers = null;
      let tryCompound = false;

      if (isPoliceDistrict) {
        if (!hasPharmacyHere) {
          w = 90; h = 68; kind = "pharmacy"; height = 52; tint = "#047857";
        } else {
          w = 68 + Math.floor(rng() * 38);
          h = 58 + Math.floor(rng() * 34);
          kind = "commercial";
          height = 75 + Math.floor(rng() * 65);
          tint = pick(COMM_TINTS);
          roofDetail = rng() < 0.5 ? "ac" : "none";
        }
      } else if (zone === "industrial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 0) {
          w = 118; h = 80; kind = "dealership"; height = 56; tint = "#0e7490";
        } else {
          w = 95 + Math.floor(rng() * 90);
          h = 72 + Math.floor(rng() * 75);
          kind = "industry";
          height = 50 + Math.floor(rng() * 44);
          tint = pick(IND_TINTS);
          roofStyle = rng() < 0.45 ? "sawtooth" : "flat";
          roofDetail = rng() < 0.45 ? "stacks" : rng() < 0.75 ? "silos" : "ac";
          tryCompound = rng() < 0.38;
        }
      } else if (zone === "commercial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 0) {
          w = 118; h = 80; kind = "dealership"; height = 56; tint = "#0e7490";
        } else if (!hasPharmacyHere && pharmacies.length < 6 && a === 1) {
          w = 92; h = 70; kind = "pharmacy"; height = 52; tint = "#047857";
        } else if (!hasShopHere && a <= 3) {
          w = 94; h = 74; kind = "shop"; height = 54; tint = "#b45309";
        } else {
          const isSkyscraper = rng() < 0.36;
          if (isSkyscraper) {
            w = 66 + Math.floor(rng() * 54);
            h = 66 + Math.floor(rng() * 54);
            height = 145 + Math.floor(rng() * 115); // Tall night skyline towers
            roofStyle = "stepped";
            roofDetail = rng() < 0.65 ? "spire" : "helipad";
            tiers = [
              { scale: 0.74, height: Math.round(height * 0.22) },
              { scale: 0.48, height: Math.round(height * 0.16) }
            ];
          } else {
            w = 56 + Math.floor(rng() * 72);
            h = 52 + Math.floor(rng() * 64);
            height = 68 + Math.floor(rng() * 68);
            roofDetail = rng() < 0.5 ? "ac" : "none";
            tryCompound = rng() < 0.34;
          }
          kind = "commercial";
          tint = pick(COMM_TINTS);
        }
      } else {
        // Residential: neighborhood pharmacy + lots of varied houses & apartments
        if (!hasPharmacyHere && pharmacies.length < 6 && i % 3 === 1 && a === 0) {
          w = 88; h = 66; kind = "pharmacy"; height = 50; tint = "#047857";
        } else {
          const rType = rng();
          if (rType < 0.28) {
            // Apartment mid-rise / high-rise
            w = 64 + Math.floor(rng() * 58);
            h = 56 + Math.floor(rng() * 48);
            kind = "apartment";
            height = 88 + Math.floor(rng() * 92);
            tint = pick(APT_TINTS);
            roofStyle = rng() < 0.3 ? "stepped" : "flat";
            roofDetail = rng() < 0.55 ? "water_tank" : "ac";
            if (roofStyle === "stepped") {
              tiers = [{ scale: 0.72, height: 24 }];
            }
            tryCompound = roofStyle === "flat" && rng() < 0.32;
          } else {
            // Rentable House (small cottage, medium suburban, wide villa, or 2-story)
            const sizeRoll = rng();
            if (sizeRoll < 0.35) {
              w = 48 + Math.floor(rng() * 18);
              h = 44 + Math.floor(rng() * 16);
              height = 34 + Math.floor(rng() * 8);
            } else if (sizeRoll < 0.75) {
              w = 60 + Math.floor(rng() * 24);
              h = 52 + Math.floor(rng() * 22);
              height = 40 + Math.floor(rng() * 12);
            } else {
              w = 76 + Math.floor(rng() * 24);
              h = 58 + Math.floor(rng() * 24);
              height = 46 + Math.floor(rng() * 14);
            }
            kind = "house";
            tint = pick(HOUSE_TINTS);
            roofTint = pick(ROOF_TINTS);
            roofStyle = rng() < 0.65 ? "pitched" : "hip";
          }
        }
      }

      const x = Math.floor(minX + rng() * Math.max(1, maxX - minX - w));
      const y = Math.floor(minY + rng() * Math.max(1, maxY - minY - h));
      const rect = {
        x, y, w, h, height, kind, roofStyle, roofDetail, tint, roofTint, tiers,
        territoryId: i
      };

      if (!canPlace(rect, WORLD_CONFIG.alleyGap, isPoliceDistrict)) continue;

      // Optional L-shaped or T-shaped wing (real second collider rect for non-box silhouettes!)
      let wingRect = null;
      if (tryCompound && kind !== "house") {
        const gId = nextGroupId++;
        rect.groupId = gId;
        const wingW = Math.max(36, Math.floor(w * (0.45 + rng() * 0.25)));
        const wingH = Math.max(36, Math.floor(h * (0.45 + rng() * 0.25)));
        const side = Math.floor(rng() * 4);
        let wx = x, wy = y;
        if (side === 0) { wx = x + w - 4; wy = y + (rng() < 0.5 ? 0 : Math.max(0, h - wingH)); }
        else if (side === 1) { wx = x - wingW + 4; wy = y + (rng() < 0.5 ? 0 : Math.max(0, h - wingH)); }
        else if (side === 2) { wx = x + (rng() < 0.5 ? 0 : Math.max(0, w - wingW)); wy = y + h - 4; }
        else { wx = x + (rng() < 0.5 ? 0 : Math.max(0, w - wingW)); wy = y - wingH + 4; }

        const candidateWing = {
          x: Math.floor(wx),
          y: Math.floor(wy),
          w: wingW,
          h: wingH,
          height: Math.max(38, Math.round(height * (0.68 + rng() * 0.24))),
          kind,
          roofStyle: "flat",
          roofDetail: "none",
          tint,
          roofTint,
          tiers: null,
          territoryId: i,
          groupId: gId,
          isWing: true
        };
        if (canPlace(candidateWing, WORLD_CONFIG.alleyGap, isPoliceDistrict)) {
          wingRect = candidateWing;
        }
      }

      localBlocked.push(rect);
      if (wingRect) localBlocked.push(wingRect);

      if (kind === "house") {
        const houseId = "h_" + houses.length;
        // Daily rent scales cleanly with house footprint ($80 to $180/day)
        const dailyRent = Math.max(80, Math.min(180, 60 + Math.round((w * h) / 450) * 10));
        const rentPrice = dailyRent; // Initial first day's rent
        rect.houseId = houseId;
        rect.rentPrice = rentPrice;
        rect.dailyRent = dailyRent;
        houses.push({
          id: houseId,
          territoryId: i,
          districtName: name,
          x, y, w, h,
          cx: x + w * 0.5,
          cy: y + h * 0.5,
          rentPrice,
          dailyRent
        });
      } else if (kind === "shop") {
        hasShopHere = true;
        shops.push({
          id: shops.length,
          territoryId: i,
          name: "Ammu-Street (" + name + ")",
          x: x + w * 0.5,
          y: y + h * 0.5,
          w, h
        });
      } else if (kind === "dealership") {
        hasDealerHere = true;
        dealerships.push({
          id: dealerships.length,
          territoryId: i,
          name: "Auto Motors (" + name + ")",
          x: x + w * 0.5,
          y: y + h * 0.5,
          w, h
        });
      } else if (kind === "pharmacy") {
        hasPharmacyHere = true;
        pharmacies.push({
          id: pharmacies.length,
          territoryId: i,
          name: "City Pharmacy (" + name + ")",
          x: x + w * 0.5,
          y: y + h * 0.5,
          w, h
        });
      }

      buildings.push(rect);
      if (wingRect) buildings.push(wingRect);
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

  // 5. Streetlights along avenue curbs (well-spaced for smooth nighttime 3D FPS)
  const MIN_LAMP_DIST_SQ = 185 * 185;
  const tryAddLamp = (lx, ly, angle, color) => {
    if (lx < 40 || lx > size - 40 || ly < 40 || ly > size - 40) return;
    for (let i = 0; i < streetlights.length; i++) {
      const dx = streetlights[i].x - lx;
      const dy = streetlights[i].y - ly;
      if (dx * dx + dy * dy < MIN_LAMP_DIST_SQ) return;
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (lx >= b.x - 10 && lx <= b.x + b.w + 10 && ly >= b.y - 10 && ly <= b.y + b.h + 10) return;
    }
    streetlights.push({
      id: streetlights.length,
      x: Math.round(lx),
      y: Math.round(ly),
      angle: Number(angle.toFixed(2)),
      color
    });
  };

  for (let i = 0; i < territories.length; i++) {
    const t = territories[i];
    const ip = t.innerPoly;
    const lampColor = t.isCivic ? "#bae6fd" : t.zone === "commercial" ? "#fef08a" : "#ffb74d";

    for (let e = 0; e < ip.length; e++) {
      const a = ip[e];
      const b = ip[(e + 1) % ip.length];
      const edgeLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (edgeLen < 120) continue;

      const steps = Math.max(1, Math.floor(edgeLen / 220));
      // Outward normal pointing from block center toward avenue
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      let nx = -(b.y - a.y) / edgeLen;
      let ny = (b.x - a.x) / edgeLen;
      if ((mx - t.center.x) * nx + (my - t.center.y) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      const armAngle = Math.atan2(ny, nx);

      for (let s = 1; s <= steps; s++) {
        const frac = s / (steps + 1);
        const lx = a.x + (b.x - a.x) * frac + nx * 6;
        const ly = a.y + (b.y - a.y) * frac + ny * 6;
        tryAddLamp(lx, ly, armAngle, lampColor);
      }
    }
  }

  // Build spatial grid for O(1) nearby building queries
  const spatial = buildSpatialIndex(buildings, size, WORLD_CONFIG.spatialCellSize);

  return {
    seed: seedString,
    size,
    territories,
    buildings,
    shops,
    dealerships,
    pharmacies,
    gasStations,
    mechanics,
    parkings,
    houses,
    streetlights,
    policeStation,
    spatial
  };
}

function getTerritoryAt(world, x, y) {
  let best = null;
  let bestD2 = Infinity;
  for (let i = 0; i < world.territories.length; i++) {
    const t = world.territories[i];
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
  getNearbyBuildings,
  getNearbyStreetlights,
  pointInPoly,
  pointInRect,
  segmentRectHit,
  segmentCircleHit
};
