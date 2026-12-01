// =========================================================================
// sc2d/worldGen.js — 3-Island Tokyo Night City Generator (Node + Browser)
// Main Island + North Bank Island + South Airport & Speedway Island
// + Police HQ Jail Cell & Armory + Robbable Stores & Smugglers
// =========================================================================

const WORLD_CONFIG = {
  size: 3800,             // Main central island bounds (0..3800)
  territoryCount: 26,     // Main island organic Voronoi districts
  roadHalfWidth: 64,      // Full 128px wide avenues
  outerSidewalkWidth: 32, // Sidewalk along inside of seawalls
  highwayWidth: 140,      // Cross-city West-East exit highway width
  highwaySidewalk: 18,    // Pedestrian strip along highway & bridges
  highwayExitExt: 280,    // West/East exit bridge length over water
  bridgeWidth: 140,       // North/South island connector bridge road width
  bridgeLength: 480,      // Water channel span between islands
  alleyGap: 24,
  downtownAlleyGap: 16,
  spatialCellSize: 200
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

function buildVoronoiCellsRect(sites, minX, minY, maxX, maxY) {
  const cells = [];
  for (let i = 0; i < sites.length; i++) {
    let poly = [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY }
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

function insetVoronoiCell(poly, cx, cy, roadInset, hwY, hwInset) {
  let out = poly.slice();
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;

    let nx = -dy / len;
    let ny = dx / len;
    if ((cx - a.x) * nx + (cy - a.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }

    const onHighwayEdge = Math.abs(a.y - hwY) < 1.5 && Math.abs(b.y - hwY) < 1.5;
    const dist = onHighwayEdge ? hwInset : roadInset;
    out = clipPolygon(out, a.x + nx * dist, a.y + ny * dist, nx, ny);
    if (out.length < 3) return shrinkPolygon(poly, cx, cy, roadInset);
  }
  return out;
}

function getHorizontalEdgeSpan(poly, targetY, eps = 2.0) {
  if (!poly || poly.length < 3) return null;
  let best = null;
  let bestLen = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (Math.abs(a.y - targetY) <= eps && Math.abs(b.y - targetY) <= eps) {
      const x1 = Math.min(a.x, b.x);
      const x2 = Math.max(a.x, b.x);
      if (x2 - x1 > bestLen) {
        bestLen = x2 - x1;
        best = { x1, x2 };
      }
    }
  }
  return best;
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

function segmentBoxHit3D(x1, y1, z1, x2, y2, z2, b) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < b.x || x1 > b.x + b.w) return null;
  } else {
    let tx1 = (b.x - x1) / dx;
    let tx2 = (b.x + b.w - x1) / dx;
    if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < b.y || y1 > b.y + b.h) return null;
  } else {
    let ty1 = (b.y - y1) / dy;
    let ty2 = (b.y + b.h - y1) / dy;
    if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
    tmin = Math.max(tmin, ty1);
    tmax = Math.min(tmax, ty2);
    if (tmin > tmax) return null;
  }

  const zTop = (b.totalHeight || b.height || 58) + 2;
  if (Math.abs(dz) < 1e-8) {
    if (z1 < 0 || z1 > zTop) return null;
  } else {
    let tz1 = (0 - z1) / dz;
    let tz2 = (zTop - z1) / dz;
    if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
    tmin = Math.max(tmin, tz1);
    tmax = Math.min(tmax, tz2);
    if (tmin > tmax) return null;
  }

  return tmin;
}

function segmentCylinderHit3D(x1, y1, z1, x2, y2, z2, cx, cy, radius, zMin, zMax) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dz) < 1e-8) {
    if (z1 < zMin || z1 > zMax) return null;
  } else {
    let tz1 = (zMin - z1) / dz;
    let tz2 = (zMax - z1) / dz;
    if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
    tmin = Math.max(tmin, tz1);
    tmax = Math.min(tmax, tz2);
    if (tmin > tmax) return null;
  }

  const fx = x1 - cx;
  const fy = y1 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-8) {
    return (fx * fx + fy * fy <= radius * radius) ? tmin : null;
  }

  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sq = Math.sqrt(disc);
  const tc1 = (-b - sq) / (2 * a);
  const tc2 = (-b + sq) / (2 * a);
  const tStart = Math.max(tmin, tc1);
  const tEnd = Math.min(tmax, tc2);
  if (tStart <= tEnd && tEnd >= 0 && tStart <= 1) return Math.max(0, tStart);
  return null;
}

const DISTRICT_PREFIX = [
  "Shibuya", "Shinjuku", "Grove", "Idle", "Akiba", "Verona", "Willow", "Ocean",
  "Market", "Temple", "Vine", "Rodeo", "Docks", "Jefferson", "Ganton", "Glen",
  "Kabuki", "Downtown", "Harbor", "South", "Mulholland", "Commerce", "Ginza", "Neon"
];
const DISTRICT_SUFFIX = [
  "Heights", "Flats", "Block", "Yard", "Corner", "Plaza", "District",
  "Side", "Strip", "Park", "Square", "Row", "Gardens", "Crossing"
];

const HOUSE_TINTS = ["#d6c5b3", "#c7b8a1", "#b8c4cc", "#d1bca8", "#c2b0a3", "#cfc8b8"];
const ROOF_TINTS  = ["#7c3f2c", "#5b3a29", "#475569", "#6b3226", "#5c4d3c"];
const APT_TINTS   = ["#475569", "#52525b", "#3f4c5e", "#5b534f", "#3d4856"];
const COMM_TINTS  = ["#334155", "#3f3f46", "#2e3b4e", "#3a4252", "#263042"];
const IND_TINTS   = ["#334155", "#3b3f46", "#44403c", "#2d3748"];
const NEON_COLORS = ["#ff2a85", "#00f0ff", "#a855f7", "#fde047", "#22c55e", "#ff6b00", "#38bdf8", "#f43f5e"];

function buildSpatialIndex(buildings, bounds, cellSize) {
  const minX = bounds.minX;
  const minY = bounds.minY;
  const cols = Math.ceil((bounds.maxX - minX) / cellSize);
  const rows = Math.ceil((bounds.maxY - minY) / cellSize);
  const cells = new Array(cols * rows);
  for (let i = 0; i < cells.length; i++) cells[i] = [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const minCx = Math.max(0, Math.floor((b.x - minX) / cellSize));
    const maxCx = Math.min(cols - 1, Math.floor((b.x + b.w - minX) / cellSize));
    const minCy = Math.max(0, Math.floor((b.y - minY) / cellSize));
    const maxCy = Math.min(rows - 1, Math.floor((b.y + b.h - minY) / cellSize));
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        cells[cy * cols + cx].push(b);
      }
    }
  }
  return { cellSize, minX, minY, cols, rows, cells };
}

function getNearbyBuildings(world, x, y, radius) {
  const grid = world.spatial;
  if (!grid) return world.buildings;
  const cs = grid.cellSize;
  const cols = grid.cols;
  const rows = grid.rows;
  const minCx = Math.max(0, Math.floor((x - radius - grid.minX) / cs));
  const maxCx = Math.min(cols - 1, Math.floor((x + radius - grid.minX) / cs));
  const minCy = Math.max(0, Math.floor((y - radius - grid.minY) / cs));
  const maxCy = Math.min(rows - 1, Math.floor((y + radius - grid.minY) / cs));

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

function isOnExitHighway(world, x, y, includeSidewalk = false) {
  const hw = world.highway;
  if (!hw) return false;
  const pad = includeSidewalk ? hw.sidewalk : 0;
  return y >= hw.yMin - pad && y <= hw.yMax + pad;
}

function isOnRaceTrack(world, x, y, extraPad = 0) {
  const rt = world.raceTrack;
  if (!rt) return false;
  const dx = Math.max(0, Math.abs(x - rt.cx) - rt.halfStraight);
  const dy = y - rt.cy;
  const d = Math.hypot(dx, dy);
  return Math.abs(d - rt.radius) <= (rt.halfWidth + extraPad);
}

function isInsideBank(world, x, y) {
  if (!world || !world.bank) return false;
  return pointInRect(x, y, world.bank.interior);
}

function isOnGrass(world, x, y) {
  if (!world) return false;
  if (isOnExitHighway(world, x, y, true)) return false;

  if (world.islands && y < world.islands.main.yMin) return false;

  if (world.islands && y > world.islands.main.yMax) {
    const si = world.islands.south;
    if (y < si.yMin + 32 || y > si.yMax - 32 || x < si.xMin + 32 || x > si.xMax - 32) return false;
    if (x >= 1812 && x <= 1988 && y <= 5260) return false;
    if (y >= 4560 && y <= 4720 && x >= 620 && x <= 2120) return false;
    if (world.airport) {
      if (pointInRect(x, y, world.airport.runway)) return false;
      if (pointInRect(x, y, world.airport.apron)) return false;
      for (const tw of world.airport.taxiways) if (pointInRect(x, y, tw)) return false;
    }
    if (isOnRaceTrack(world, x, y, 10)) return false;
    for (const pk of world.parkings) if (pointInRect(x, y, pk)) return false;
    for (const gs of (world.gasStations || [])) if (pointInRect(x, y, gs.pad)) return false;
    for (const mc of (world.mechanics || [])) if (pointInRect(x, y, mc.bay)) return false;
    for (const hp of (world.helipads || [])) if (Math.hypot(x - hp.x, y - hp.y) <= hp.r + 6) return false;
    return x >= 1988;
  }

  const perimEdge = (world.perimeter ? world.perimeter.roadOuterEdge : 160);
  if (x < perimEdge || x > world.size - perimEdge || y < perimEdge || y > world.size - perimEdge) return false;

  const terr = getTerritoryAt(world, x, y);
  if (!terr || terr.zone !== "residential") return false;
  if (!pointInPoly(x, y, terr.innerPoly)) return false;

  for (let i = 0; i < world.parkings.length; i++) if (pointInRect(x, y, world.parkings[i])) return false;
  for (let i = 0; i < (world.gasStations || []).length; i++) if (pointInRect(x, y, world.gasStations[i].pad)) return false;
  for (let i = 0; i < (world.mechanics || []).length; i++) if (pointInRect(x, y, world.mechanics[i].bay)) return false;
  for (let i = 0; i < (world.helipads || []).length; i++) {
    const hp = world.helipads[i];
    if (Math.hypot(x - hp.x, y - hp.y) <= hp.r + 6) return false;
  }
  return true;
}

function resolveLandBounds(world, entity, radius) {
  const zones = world.navZones;
  if (!zones || zones.length === 0) return false;

  let bestX = entity.x;
  let bestY = entity.y;
  let bestD2 = Infinity;

  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const minX = z.xMin + (z.padLeft ? radius : 0);
    const maxX = z.xMax - (z.padRight ? radius : 0);
    const minY = z.yMin + (z.padTop ? radius : 0);
    const maxY = z.yMax - (z.padBottom ? radius : 0);

    if (entity.x >= minX && entity.x <= maxX && entity.y >= minY && entity.y <= maxY) {
      return false;
    }

    const cx = Math.max(minX, Math.min(maxX, entity.x));
    const cy = Math.max(minY, Math.min(maxY, entity.y));
    const dx = entity.x - cx;
    const dy = entity.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestX = cx;
      bestY = cy;
    }
  }

  entity.x = bestX;
  entity.y = bestY;
  return true;
}

function generateWorld(seedString) {
  const rng = mulberry32(hashSeed(seedString));
  const size = WORLD_CONFIG.size; // 3800
  const totalCount = WORLD_CONFIG.territoryCount;
  const northCount = Math.floor(totalCount / 2);
  const southCount = totalCount - northCount;
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

  const outerSW = WORLD_CONFIG.outerSidewalkWidth; // 32
  const roadHW = WORLD_CONFIG.roadHalfWidth;       // 64
  const voronoiMin = outerSW + roadHW;             // 96
  const voronoiMax = size - voronoiMin;            // 3704

  const hwY = Math.round(size * 0.5);
  const hwHalf = Math.round(WORLD_CONFIG.highwayWidth * 0.5); // 70
  const hwSW = WORLD_CONFIG.highwaySidewalk;                  // 18
  const hwLotInset = hwHalf + hwSW;                           // 88
  const highway = {
    axis: "x",
    y: hwY,
    width: WORLD_CONFIG.highwayWidth,
    yMin: hwY - hwHalf,
    yMax: hwY + hwHalf,
    sidewalk: hwSW,
    corridorMin: hwY - hwLotInset,
    corridorMax: hwY + hwLotInset,
    exitExtension: WORLD_CONFIG.highwayExitExt,
    sidewalkSegments: []
  };

  const brX = Math.round(size * 0.5); // 1900
  const brHalf = Math.round(WORLD_CONFIG.bridgeWidth * 0.5); // 70
  const brSW = WORLD_CONFIG.highwaySidewalk;                 // 18
  const brCorrHalf = brHalf + brSW;                          // 88
  const brLen = WORLD_CONFIG.bridgeLength;                   // 480

  const northIsland = {
    id: "north", name: "North Financial Island",
    xMin: 700, xMax: 3100, yMin: -brLen - 1500, yMax: -brLen, w: 2400, h: 1500
  };
  const southIsland = {
    id: "south", name: "South Airport & Speedway Island",
    xMin: 500, xMax: 3300, yMin: size + brLen, yMax: size + brLen + 1600, w: 2800, h: 1600
  };
  const mainIsland = {
    id: "main", name: "Central Tokyo Island",
    xMin: 0, xMax: size, yMin: 0, yMax: size, w: size, h: size
  };
  const islands = { main: mainIsland, north: northIsland, south: southIsland };

  const northBridge = {
    id: "north_bridge", name: "North Financial Bridge",
    x: brX, width: WORLD_CONFIG.bridgeWidth, sidewalk: brSW,
    xMin: brX - brHalf, xMax: brX + brHalf,
    corridorMin: brX - brCorrHalf, corridorMax: brX + brCorrHalf,
    yMin: northIsland.yMax, yMax: 0
  };
  const southBridge = {
    id: "south_bridge", name: "South Speedway Bridge",
    x: brX, width: WORLD_CONFIG.bridgeWidth, sidewalk: brSW,
    xMin: brX - brHalf, xMax: brX + brHalf,
    corridorMin: brX - brCorrHalf, corridorMax: brX + brCorrHalf,
    yMin: size, yMax: southIsland.yMin
  };
  const bridges = [northBridge, southBridge];

  const wallT = 12, wallH = 16;
  const perimeter = {
    sidewalkWidth: outerSW,
    roadWidth: roadHW * 2,
    roadOuterEdge: outerSW + roadHW * 2,
    wallThickness: wallT,
    wallHeight: wallH,
    waterLevel: -28,
    walls: [
      { x: -wallT, y: -wallT, w: northBridge.corridorMin + wallT, h: wallT, height: wallH },
      { x: northBridge.corridorMax, y: -wallT, w: size + wallT - northBridge.corridorMax, h: wallT, height: wallH },
      { x: -wallT, y: size, w: southBridge.corridorMin + wallT, h: wallT, height: wallH },
      { x: southBridge.corridorMax, y: size, w: size + wallT - southBridge.corridorMax, h: wallT, height: wallH },
      { x: -wallT, y: 0, w: wallT, h: highway.corridorMin, height: wallH },
      { x: -wallT, y: highway.corridorMax, w: wallT, h: size - highway.corridorMax, height: wallH },
      { x: size, y: 0, w: wallT, h: highway.corridorMin, height: wallH },
      { x: size, y: highway.corridorMax, w: wallT, h: size - highway.corridorMax, height: wallH },

      { x: northIsland.xMin - wallT, y: northIsland.yMin - wallT, w: northIsland.w + wallT * 2, h: wallT, height: wallH },
      { x: northIsland.xMin - wallT, y: northIsland.yMin, w: wallT, h: northIsland.h, height: wallH },
      { x: northIsland.xMax, y: northIsland.yMin, w: wallT, h: northIsland.h, height: wallH },
      { x: northIsland.xMin - wallT, y: northIsland.yMax, w: northBridge.corridorMin - (northIsland.xMin - wallT), h: wallT, height: wallH },
      { x: northBridge.corridorMax, y: northIsland.yMax, w: (northIsland.xMax + wallT) - northBridge.corridorMax, h: wallT, height: wallH },

      { x: southIsland.xMin - wallT, y: southIsland.yMax, w: southIsland.w + wallT * 2, h: wallT, height: wallH },
      { x: southIsland.xMin - wallT, y: southIsland.yMin, w: wallT, h: southIsland.h, height: wallH },
      { x: southIsland.xMax, y: southIsland.yMin, w: wallT, h: southIsland.h, height: wallH },
      { x: southIsland.xMin - wallT, y: southIsland.yMin - wallT, w: southBridge.corridorMin - (southIsland.xMin - wallT), h: wallT, height: wallH },
      { x: southBridge.corridorMax, y: southIsland.yMin - wallT, w: (southIsland.xMax + wallT) - southBridge.corridorMax, h: wallT, height: wallH }
    ]
  };

  const navZones = [
    { xMin: 0, xMax: size, yMin: 0, yMax: size, padLeft: true, padRight: true, padTop: true, padBottom: true },
    { xMin: northIsland.xMin, xMax: northIsland.xMax, yMin: northIsland.yMin, yMax: northIsland.yMax, padLeft: true, padRight: true, padTop: true, padBottom: true },
    { xMin: southIsland.xMin, xMax: southIsland.xMax, yMin: southIsland.yMin, yMax: southIsland.yMax, padLeft: true, padRight: true, padTop: true, padBottom: true },
    { xMin: northBridge.corridorMin, xMax: northBridge.corridorMax, yMin: northIsland.yMax - 48, yMax: 48, padLeft: true, padRight: true, padTop: false, padBottom: false },
    { xMin: southBridge.corridorMin, xMax: southBridge.corridorMax, yMin: size - 48, yMax: southIsland.yMin + 48, padLeft: true, padRight: true, padTop: false, padBottom: false },
    { xMin: -highway.exitExtension, xMax: size + highway.exitExtension, yMin: highway.corridorMin, yMax: highway.corridorMax, padLeft: false, padRight: false, padTop: true, padBottom: true }
  ];

  // =========================================================================
  // PART 1: MAIN CENTRAL ISLAND (VORONOI DISTRICTS + TOKYO DOWNTOWN)
  // =========================================================================
  function buildHalfVoronoi(count, minY, maxY, halfLabel) {
    let sites = [];
    const padX = 110, padY = 110;
    for (let i = 0; i < count; i++) {
      sites.push({
        x: voronoiMin + padX + rng() * (voronoiMax - voronoiMin - padX * 2),
        y: minY + padY + rng() * (maxY - minY - padY * 2)
      });
    }
    let cells = buildVoronoiCellsRect(sites, voronoiMin, minY, voronoiMax, maxY);
    for (let pass = 0; pass < 3; pass++) {
      sites = cells.map((poly, idx) => {
        if (poly.length < 3) return sites[idx];
        const c = polygonCentroid(poly);
        return {
          x: Math.max(voronoiMin + 85, Math.min(voronoiMax - 85, c.x)),
          y: Math.max(minY + 85, Math.min(maxY - 85, c.y))
        };
      });
      cells = buildVoronoiCellsRect(sites, voronoiMin, minY, voronoiMax, maxY);
    }
    return cells.map((poly, idx) => ({ poly, site: sites[idx], half: halfLabel }));
  }

  const allCells = buildHalfVoronoi(northCount, voronoiMin, hwY, "north")
    .concat(buildHalfVoronoi(southCount, hwY, voronoiMax, "south"));

  const cellMeta = allCells.map((entry) => {
    const poly = entry.poly;
    if (poly.length < 3) return null;
    const polyCenter = polygonCentroid(poly);
    const innerPoly = insetVoronoiCell(poly, polyCenter.x, polyCenter.y, roadHW, hwY, hwLotInset);
    const roadEdgePoly = insetVoronoiCell(poly, polyCenter.x, polyCenter.y, roadHW, hwY, hwHalf);
    const innerCenter = polygonCentroid(innerPoly);
    return {
      poly, site: entry.site, half: entry.half, innerPoly, roadEdgePoly,
      center: { x: Math.round(innerCenter.x), y: Math.round(innerCenter.y) },
      innerArea: innerCenter.area
    };
  });

  // Expanded Police HQ to house the Jail Cell (NW corner) + Armory Locker (NE wall) + Patrol Lot
  const HQ_W = 240, HQ_H = 156, HQ_LOT_W = 172, HQ_LOT_H = 70, HQ_GAP = 24;
  const HQ_TOTAL_H = HQ_H + HQ_GAP + HQ_LOT_H; // 250
  let policeCellIdx = 0;
  let bestPoliceScore = Infinity;

  for (let i = 0; i < cellMeta.length; i++) {
    const m = cellMeta[i];
    if (!m || m.half !== "north") continue;
    const testRect = {
      x: Math.round(m.center.x - HQ_W * 0.5),
      y: Math.round(m.center.y - HQ_TOTAL_H * 0.5),
      w: HQ_W, h: HQ_TOTAL_H
    };
    const fitsClean = rectInsidePoly(testRect, m.innerPoly, 10);
    const dist = Math.hypot(m.center.x - size * 0.5, m.center.y - (hwY - 460));
    const score = dist + (fitsClean ? 0 : 10000 - m.innerArea * 0.01);
    if (score < bestPoliceScore) { bestPoliceScore = score; policeCellIdx = i; }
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
  const helipads = [];
  const robStores = [];
  const smugglers = [];
  const streetlights = [];
  let policeStation = null;
  let nextGroupId = 1;
  const usedNames = new Set();
  let mainIslandHelipads = 0;
  let mainIslandSmugglers = 0;

  highway.sidewalkSegments.push(
    { side: "north", x1: 0, x2: outerSW, y: highway.corridorMin, h: hwSW, isLotFrontage: false },
    { side: "south", x1: 0, x2: outerSW, y: highway.yMax, h: hwSW, isLotFrontage: false },
    { side: "north", x1: size - outerSW, x2: size, y: highway.corridorMin, h: hwSW, isLotFrontage: false },
    { side: "south", x1: size - outerSW, x2: size, y: highway.yMax, h: hwSW, isLotFrontage: false }
  );

  for (let i = 0; i < cellMeta.length; i++) {
    const meta = cellMeta[i];
    if (!meta) continue;

    const { poly, innerPoly, roadEdgePoly, site, half, center } = meta;
    const isPoliceDistrict = i === policeCellIdx;
    const terrId = territories.length;

    const lotY = half === "north" ? highway.corridorMin : highway.corridorMax;
    const roadY = half === "north" ? highway.yMin : highway.yMax;
    const lotSpan = getHorizontalEdgeSpan(innerPoly, lotY, 2.5);
    const roadSpan = getHorizontalEdgeSpan(roadEdgePoly, roadY, 2.5);

    if (lotSpan && roadSpan) {
      const sx1 = Math.round(Math.max(lotSpan.x1, roadSpan.x1) + 2);
      const sx2 = Math.round(Math.min(lotSpan.x2, roadSpan.x2) - 2);
      if (sx2 - sx1 >= 18) {
        highway.sidewalkSegments.push({
          side: half, x1: sx1, x2: sx2,
          y: half === "north" ? highway.corridorMin : highway.yMax,
          h: hwSW, isLotFrontage: true, territoryId: terrId
        });
      }
    }

    const distFromCenter = Math.hypot(center.x - size * 0.5, center.y - size * 0.5);
    let zone = "residential";
    let isDowntown = false;
    if (isPoliceDistrict) { zone = "civic"; }
    else if (distFromCenter < size * 0.29) { zone = "commercial"; isDowntown = true; }
    else if (distFromCenter > size * 0.41) { zone = rng() < 0.50 ? "industrial" : "residential"; }
    else {
      const r = rng();
      zone = r < 0.34 ? "commercial" : r < 0.55 ? "industrial" : "residential";
      if (zone === "commercial" && distFromCenter < size * 0.36) isDowntown = true;
    }

    let name = "";
    if (isPoliceDistrict) { name = "Central Police HQ"; }
    else {
      for (let tries = 0; tries < 24; tries++) {
        const candidate = pick(DISTRICT_PREFIX) + " " + pick(DISTRICT_SUFFIX);
        if (!usedNames.has(candidate)) { name = candidate; usedNames.add(candidate); break; }
      }
      if (!name) name = "Sector " + (terrId + 1);
    }

    let minX = size, minY = size, maxX = 0, maxY = 0;
    for (const p of innerPoly) {
      if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
    }

    const income = zone === "civic" ? 0 : isDowntown ? 35 : zone === "industrial" ? 35 : zone === "commercial" ? 25 : 15;
    const localBlocked = [];

    const canPlace = (rect, gap, skipCenterCheck) => {
      if (!skipCenterCheck) {
        const distToCenter = Math.hypot(rect.x + rect.w * 0.5 - center.x, rect.y + rect.h * 0.5 - center.y);
        if (distToCenter < (isDowntown ? 50 : 64)) return false;
      }
      if (!rectInsidePoly(rect, innerPoly, 8)) return false;
      for (let k = 0; k < localBlocked.length; k++) {
        if (rectsOverlap(rect, localBlocked[k], gap)) return false;
      }
      return true;
    };

    const tryPlaceDriveInPOI = (kind, bldgW, bldgH, padDepth, tries) => {
      const totalH = bldgH + padDepth;
      for (let t = 0; t < tries; t++) {
        const x = Math.floor(minX + rng() * Math.max(1, maxX - minX - bldgW));
        const y = Math.floor(minY + rng() * Math.max(1, maxY - minY - totalH));
        const combined = { x, y, w: bldgW, h: totalH };
        if (!canPlace(combined, 18, isPoliceDistrict)) continue;
        const hVal = kind === "gas_station" ? 42 : 48;
        const bRect = {
          x, y, w: bldgW, h: bldgH, height: hVal, totalHeight: hVal, kind,
          roofStyle: kind === "gas_station" ? "canopy" : "flat",
          roofDetail: kind === "gas_station" ? "fuel_sign" : "garage_sign",
          tint: kind === "gas_station" ? "#b91c1c" : "#ea580c", territoryId: terrId
        };
        const padRect = { x, y: y + bldgH, w: bldgW, h: padDepth, cx: x + bldgW * 0.5, cy: y + bldgH + padDepth * 0.5 };
        localBlocked.push(combined);
        buildings.push(bRect);
        return { bRect, padRect };
      }
      return null;
    };

    if (isPoliceDistrict) {
      const wt = 14, doorW = 68, sideWallW = Math.floor((HQ_W - doorW) * 0.5); // 86
      let sx = Math.round(center.x - HQ_W * 0.5);
      let sy = Math.round(center.y - HQ_TOTAL_H * 0.5);
      if (!rectInsidePoly({ x: sx, y: sy, w: HQ_W, h: HQ_TOTAL_H }, innerPoly, 8)) {
        outerSearch:
        for (let dy = -140; dy <= 140; dy += 20) {
          for (let dx = -140; dx <= 140; dx += 20) {
            if (rectInsidePoly({ x: sx + dx, y: sy + dy, w: HQ_W, h: HQ_TOTAL_H }, innerPoly, 8)) {
              sx += dx; sy += dy; break outerSearch;
            }
          }
        }
      }

      // Outer HQ walls + Interior Jail Cell Bar Walls (NW corner: 82x62 inner cell)
      const cellW = 82, cellH = 62, barT = 8;
      buildings.push(
        { x: sx, y: sy, w: HQ_W, h: wt, height: 48, totalHeight: 48, kind: "police_wall", territoryId: terrId },
        { x: sx, y: sy, w: wt, h: HQ_H, height: 48, totalHeight: 48, kind: "police_wall", territoryId: terrId },
        { x: sx + HQ_W - wt, y: sy, w: wt, h: HQ_H, height: 48, totalHeight: 48, kind: "police_wall", territoryId: terrId },
        { x: sx, y: sy + HQ_H - wt, w: sideWallW, h: wt, height: 48, totalHeight: 48, kind: "police_wall", territoryId: terrId },
        { x: sx + HQ_W - sideWallW, y: sy + HQ_H - wt, w: sideWallW, h: wt, height: 48, totalHeight: 48, kind: "police_wall", territoryId: terrId },
        // Solid jail bars enclosing the NW Jail Cell (blocks escape & bullets!)
        { x: sx + wt + cellW, y: sy + wt, w: barT, h: cellH + barT, height: 44, totalHeight: 44, kind: "jail_bars", territoryId: terrId },
        { x: sx + wt, y: sy + wt + cellH, w: cellW + barT, h: barT, height: 44, totalHeight: 44, kind: "jail_bars", territoryId: terrId }
      );

      policeStation = {
        territoryId: terrId,
        name: "Central Police HQ",
        x: sx, y: sy, w: HQ_W, h: HQ_H,
        doorX: sx + sideWallW, doorY: sy + HQ_H - wt, doorW,
        interior: { x: sx + wt, y: sy + wt, w: HQ_W - wt * 2, h: HQ_H - wt * 2 },
        jailCell: {
          x: sx + wt, y: sy + wt, w: cellW, h: cellH,
          cx: sx + wt + Math.round(cellW * 0.5),
          cy: sy + wt + Math.round(cellH * 0.5),
          releaseX: sx + 150,
          releaseY: sy + 114
        },
        armory: {
          x: sx + 186,
          y: sy + 30
        }
      };

      const px = Math.round(sx + (HQ_W - HQ_LOT_W) * 0.5), py = sy + HQ_H + HQ_GAP;
      parkings.push({
        id: parkings.length, territoryId: terrId, name: "Police HQ Parking",
        x: px, y: py, w: HQ_LOT_W, h: HQ_LOT_H, cx: px + HQ_LOT_W * 0.5, cy: py + HQ_LOT_H * 0.5,
        spawnX: px + HQ_LOT_W * 0.5, spawnY: py + HQ_LOT_H * 0.5, spawnAngle: 0, isPoliceParking: true
      });
      localBlocked.push({ x: Math.min(sx, px) - 22, y: sy - 20, w: Math.max(HQ_W, HQ_LOT_W) + 44, h: HQ_TOTAL_H + 42 });

      const civicGas = tryPlaceDriveInPOI("gas_station", 96, 46, 56, 24);
      if (civicGas) {
        gasStations.push({ id: gasStations.length, territoryId: terrId, districtName: name, name: "Metro Fuel (" + name + ")", x: civicGas.padRect.cx, y: civicGas.padRect.cy, bldg: civicGas.bRect, pad: civicGas.padRect });
      }
    } else {
      if (mainIslandHelipads < 2 && ((mainIslandHelipads === 0 && isDowntown) || (mainIslandHelipads === 1 && zone === "industrial"))) {
        for (let ha = 0; ha < 22; ha++) {
          const hwSize = 112;
          const hx = Math.floor(minX + rng() * Math.max(1, maxX - minX - hwSize));
          const hy = Math.floor(minY + rng() * Math.max(1, maxY - minY - hwSize));
          const hpRect = { x: hx, y: hy, w: hwSize, h: hwSize };
          if (!canPlace(hpRect, 18, false)) continue;
          localBlocked.push(hpRect);
          helipads.push({
            id: helipads.length, name: "Helipad (" + name + ")",
            x: Math.round(hx + hwSize * 0.5), y: Math.round(hy + hwSize * 0.5),
            r: 48, territoryId: terrId, island: "main"
          });
          mainIslandHelipads++;
          break;
        }
      }

      if (mainIslandSmugglers < 3 && (zone === "industrial" || (zone === "residential" && terrId % 5 === 2))) {
        for (let sa = 0; sa < 20; sa++) {
          const sw = 54, sh = 54;
          const sx = Math.floor(minX + rng() * Math.max(1, maxX - minX - sw));
          const sy = Math.floor(minY + rng() * Math.max(1, maxY - minY - sh));
          const sRect = { x: sx, y: sy, w: sw, h: sh };
          if (!canPlace(sRect, 14, false)) continue;
          localBlocked.push(sRect);
          smugglers.push({
            id: smugglers.length, name: "Smuggler (" + name + ")",
            x: Math.round(sx + sw * 0.5), y: Math.round(sy + sh * 0.5),
            territoryId: terrId, island: "main"
          });
          mainIslandSmugglers++;
          break;
        }
      }

      if (terrId % 2 === 0 || zone === "commercial") {
        for (let pa = 0; pa < 24; pa++) {
          const pw = 132, ph = 64;
          const px = Math.floor(minX + rng() * Math.max(1, maxX - minX - pw));
          const py = Math.floor(minY + rng() * Math.max(1, maxY - minY - ph));
          const lotRect = { x: px, y: py, w: pw, h: ph };
          if (!canPlace(lotRect, 16, false)) continue;
          localBlocked.push(lotRect);
          parkings.push({
            id: parkings.length, territoryId: terrId, name: "Parking (" + name + ")",
            x: px, y: py, w: pw, h: ph, cx: px + pw * 0.5, cy: py + ph * 0.5,
            spawnX: px + pw * 0.5, spawnY: py + ph * 0.5, spawnAngle: 0, isPoliceParking: false
          });
          break;
        }
      }

      const wantGas = (zone === "commercial" && gasStations.length < 7 && terrId % 2 === 1) ||
                      (zone === "industrial" && gasStations.length < 7) ||
                      (zone === "residential" && gasStations.length < 6 && terrId % 4 === 0);
      if (wantGas) {
        const res = tryPlaceDriveInPOI("gas_station", 98, 46, 58, 28);
        if (res) gasStations.push({ id: gasStations.length, territoryId: terrId, districtName: name, name: "GFN Fuel (" + name + ")", x: res.padRect.cx, y: res.padRect.cy, bldg: res.bRect, pad: res.padRect });
      }

      const wantMechanic = (zone === "industrial" && mechanics.length < 6) ||
                           (zone === "commercial" && mechanics.length < 6 && terrId % 2 === 0);
      if (wantMechanic) {
        const res = tryPlaceDriveInPOI("mechanic", 104, 58, 54, 28);
        if (res) mechanics.push({ id: mechanics.length, territoryId: terrId, districtName: name, name: "Street Auto Repair (" + name + ")", x: res.padRect.cx, y: res.padRect.cy, bldg: res.bRect, bay: res.padRect });
      }
    }

    let hasShopHere = false, hasDealerHere = false, hasPharmacyHere = false, hasRobStoreHere = false;
    const localGap = isDowntown ? WORLD_CONFIG.downtownAlleyGap : WORLD_CONFIG.alleyGap;
    const attempts = isPoliceDistrict ? 18 : isDowntown ? 85 : zone === "residential" ? 56 : zone === "commercial" ? 54 : 36;
    const maxBuildings = isPoliceDistrict ? 3 : isDowntown ? 18 : zone === "residential" ? 13 : zone === "commercial" ? 12 : 8;
    let builtCount = 0;

    for (let a = 0; a < attempts && builtCount < maxBuildings; a++) {
      let w, h, kind, height, roofStyle = "flat", roofDetail = "none", tint = "#475569", roofTint = "#5b3a29";
      let tiers = null, neon = null, tryCompound = false;

      if (isPoliceDistrict) {
        if (!hasPharmacyHere) { w = 90; h = 68; kind = "pharmacy"; height = 52; tint = "#047857"; }
        else {
          w = 68 + Math.floor(rng() * 38); h = 58 + Math.floor(rng() * 34); kind = "commercial";
          height = 85 + Math.floor(rng() * 75); tint = pick(COMM_TINTS); roofDetail = rng() < 0.5 ? "ac" : "none";
          neon = { color: pick(NEON_COLORS), color2: pick(NEON_COLORS), bands: 1, verticalSign: true, side: Math.floor(rng() * 4) };
        }
      } else if (zone === "industrial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 0) { w = 118; h = 80; kind = "dealership"; height = 56; tint = "#0e7490"; }
        else {
          w = 95 + Math.floor(rng() * 88); h = 72 + Math.floor(rng() * 72); kind = "industry";
          height = 50 + Math.floor(rng() * 44); tint = pick(IND_TINTS);
          roofStyle = rng() < 0.45 ? "sawtooth" : "flat"; roofDetail = rng() < 0.45 ? "stacks" : rng() < 0.75 ? "silos" : "ac";
          tryCompound = rng() < 0.36;
        }
      } else if (zone === "commercial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 0) { w = 118; h = 80; kind = "dealership"; height = 56; tint = "#0e7490"; }
        else if (!hasPharmacyHere && pharmacies.length < 6 && a === 1) { w = 92; h = 70; kind = "pharmacy"; height = 52; tint = "#047857"; }
        else if (!hasRobStoreHere && robStores.length < 8 && a <= 4) {
          const isJewelry = robStores.length % 2 === 0;
          w = isJewelry ? 88 : 92;
          h = isJewelry ? 68 : 70;
          kind = isJewelry ? "jewelry" : "electronics";
          height = 56;
          tint = isJewelry ? "#0369a1" : "#6d28d9";
          neon = { color: isJewelry ? "#38bdf8" : "#c084fc", color2: isJewelry ? "#fef08a" : "#22d3ee", bands: 1, verticalSign: false, side: 0 };
        }
        else if (!hasShopHere && a <= 5) { w = 94; h = 74; kind = "shop"; height = 54; tint = "#b45309"; }
        else {
          const isSkyscraper = rng() < (isDowntown ? 0.58 : 0.34);
          if (isSkyscraper) {
            w = 54 + Math.floor(rng() * 52); h = 54 + Math.floor(rng() * 52);
            height = isDowntown ? (175 + Math.floor(rng() * 145)) : (135 + Math.floor(rng() * 100));
            roofStyle = "stepped"; roofDetail = rng() < 0.7 ? "spire" : "helipad";
            tiers = [{ scale: 0.74, height: Math.round(height * 0.20) }, { scale: 0.46, height: Math.round(height * 0.14) }];
          } else {
            w = 48 + Math.floor(rng() * 62); h = 46 + Math.floor(rng() * 56);
            height = isDowntown ? (90 + Math.floor(rng() * 85)) : (66 + Math.floor(rng() * 65));
            roofDetail = rng() < 0.5 ? "ac" : "none"; tryCompound = rng() < 0.34;
          }
          kind = "commercial"; tint = pick(COMM_TINTS);
          if (isDowntown || rng() < 0.45) {
            neon = { color: pick(NEON_COLORS), color2: pick(NEON_COLORS), bands: isDowntown ? (isSkyscraper ? 3 : 2) : 1, verticalSign: isDowntown ? (rng() < 0.85) : (rng() < 0.35), side: Math.floor(rng() * 4) };
          }
        }
      } else {
        if (!hasPharmacyHere && pharmacies.length < 6 && terrId % 3 === 1 && a === 0) { w = 88; h = 66; kind = "pharmacy"; height = 50; tint = "#047857"; }
        else {
          if (rng() < 0.28) {
            w = 64 + Math.floor(rng() * 56); h = 56 + Math.floor(rng() * 46); kind = "apartment";
            height = 88 + Math.floor(rng() * 90); tint = pick(APT_TINTS);
            roofStyle = rng() < 0.3 ? "stepped" : "flat"; roofDetail = rng() < 0.55 ? "water_tank" : "ac";
            if (roofStyle === "stepped") tiers = [{ scale: 0.72, height: 24 }];
            tryCompound = roofStyle === "flat" && rng() < 0.32;
          } else {
            const sr = rng();
            if (sr < 0.35) { w = 48 + Math.floor(rng() * 18); h = 44 + Math.floor(rng() * 16); height = 34 + Math.floor(rng() * 8); }
            else if (sr < 0.75) { w = 60 + Math.floor(rng() * 24); h = 52 + Math.floor(rng() * 22); height = 40 + Math.floor(rng() * 12); }
            else { w = 76 + Math.floor(rng() * 24); h = 58 + Math.floor(rng() * 24); height = 46 + Math.floor(rng() * 14); }
            kind = "house"; tint = pick(HOUSE_TINTS); roofTint = pick(ROOF_TINTS); roofStyle = rng() < 0.65 ? "pitched" : "hip";
          }
        }
      }

      const x = Math.floor(minX + rng() * Math.max(1, maxX - minX - w));
      const y = Math.floor(minY + rng() * Math.max(1, maxY - minY - h));
      let totalHeight = height;
      if (kind === "house") totalHeight += 15;
      else if (Array.isArray(tiers)) for (const tr of tiers) totalHeight += tr.height;

      const rect = { x, y, w, h, height, totalHeight, kind, roofStyle, roofDetail, tint, roofTint, tiers, neon, isDowntown, territoryId: terrId };
      if (!canPlace(rect, localGap, isPoliceDistrict)) continue;

      let wingRect = null;
      if (tryCompound && kind !== "house") {
        const gId = nextGroupId++; rect.groupId = gId;
        const wingW = Math.max(34, Math.floor(w * (0.45 + rng() * 0.25)));
        const wingH = Math.max(34, Math.floor(h * (0.45 + rng() * 0.25)));
        const side = Math.floor(rng() * 4);
        let wx = x, wy = y;
        if (side === 0) { wx = x + w - 4; wy = y + (rng() < 0.5 ? 0 : Math.max(0, h - wingH)); }
        else if (side === 1) { wx = x - wingW + 4; wy = y + (rng() < 0.5 ? 0 : Math.max(0, h - wingH)); }
        else if (side === 2) { wx = x + (rng() < 0.5 ? 0 : Math.max(0, w - wingW)); wy = y + h - 4; }
        else { wx = x + (rng() < 0.5 ? 0 : Math.max(0, w - wingW)); wy = y - wingH + 4; }
        const wingHVal = Math.max(38, Math.round(height * (0.65 + rng() * 0.24)));
        const cw = { x: Math.floor(wx), y: Math.floor(wy), w: wingW, h: wingH, height: wingHVal, totalHeight: wingHVal, kind, roofStyle: "flat", roofDetail: "none", tint, roofTint, tiers: null, neon: isDowntown ? { color: pick(NEON_COLORS), color2: pick(NEON_COLORS), bands: 1, verticalSign: false, side: 0 } : null, isDowntown, territoryId: terrId, groupId: gId, isWing: true };
        if (canPlace(cw, localGap, isPoliceDistrict)) wingRect = cw;
      }

      localBlocked.push(rect);
      if (wingRect) localBlocked.push(wingRect);

      if (kind === "house") {
        const houseId = "h_" + houses.length;
        const dailyRent = Math.max(220, Math.min(520, 140 + Math.round((w * h) / 380) * 20));
        rect.houseId = houseId; rect.rentPrice = dailyRent; rect.dailyRent = dailyRent;
        houses.push({ id: houseId, territoryId: terrId, districtName: name, x, y, w, h, cx: x + w * 0.5, cy: y + h * 0.5, rentPrice: dailyRent, dailyRent });
      } else if (kind === "shop") { hasShopHere = true; shops.push({ id: shops.length, territoryId: terrId, name: "Ammu-Street (" + name + ")", x: x + w * 0.5, y: y + h * 0.5, w, h }); }
      else if (kind === "dealership") { hasDealerHere = true; dealerships.push({ id: dealerships.length, territoryId: terrId, name: "Auto Motors (" + name + ")", x: x + w * 0.5, y: y + h * 0.5, w, h }); }
      else if (kind === "pharmacy") { hasPharmacyHere = true; pharmacies.push({ id: pharmacies.length, territoryId: terrId, name: "City Pharmacy (" + name + ")", x: x + w * 0.5, y: y + h * 0.5, w, h }); }
      else if (kind === "jewelry" || kind === "electronics") {
        hasRobStoreHere = true;
        const storeId = robStores.length;
        rect.robStoreId = storeId;
        robStores.push({
          id: storeId, kind, lootType: kind === "jewelry" ? "jewelry" : "electronics",
          territoryId: terrId, districtName: name,
          name: (kind === "jewelry" ? "Diamond Jewelry" : "Cyber Electronics") + " (" + name + ")",
          x: Math.round(x + w * 0.5), y: Math.round(y + h * 0.5), w, h
        });
      }

      buildings.push(rect);
      if (wingRect) buildings.push(wingRect);
      builtCount++;
    }

    territories.push({
      id: terrId, name, zone, half, island: "main", isDowntown, isCivic: isPoliceDistrict, income, site, center,
      poly: poly.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      innerPoly: innerPoly.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
    });
  }

  // =========================================================================
  // PART 2: NORTH ISLAND — FINANCIAL DISTRICT & CITY BANK (4 VAULTS)
  // =========================================================================
  const nWestId = territories.length;
  const nEastId = territories.length + 1;

  territories.push(
    {
      id: nWestId, name: "Financial West (Bank)", zone: "commercial", island: "north",
      isDowntown: true, isCivic: false, income: 40,
      site: { x: 1300, y: -1230 }, center: { x: 1300, y: -1230 },
      poly: [{ x: 732, y: -1948 }, { x: 1900, y: -1948 }, { x: 1900, y: -512 }, { x: 732, y: -512 }],
      innerPoly: [{ x: 830, y: -1840 }, { x: 1830, y: -1840 }, { x: 1830, y: -620 }, { x: 830, y: -620 }]
    },
    {
      id: nEastId, name: "Financial East (Heli)", zone: "commercial", island: "north",
      isDowntown: true, isCivic: false, income: 40,
      site: { x: 2500, y: -1230 }, center: { x: 2500, y: -1230 },
      poly: [{ x: 1900, y: -1948 }, { x: 3068, y: -1948 }, { x: 3068, y: -512 }, { x: 1900, y: -512 }],
      innerPoly: [{ x: 1970, y: -1840 }, { x: 2970, y: -1840 }, { x: 2970, y: -620 }, { x: 1970, y: -620 }]
    }
  );

  const bkW = 340, bkH = 240, bkT = 16, bkDoorW = 84;
  const bkX = 1900 - bkW * 0.5, bkY = -1580;
  const bkSideW = Math.floor((bkW - bkDoorW) * 0.5);
  const bkDivY = bkY + 126, bkDivDoorW = 72;
  const bkDivSideW = Math.floor((bkW - bkT * 2 - bkDivDoorW) * 0.5);

  buildings.push(
    { x: bkX, y: bkY, w: bkW, h: bkT, height: 74, totalHeight: 74, kind: "bank_wall", territoryId: nWestId },
    { x: bkX, y: bkY, w: bkT, h: bkH, height: 74, totalHeight: 74, kind: "bank_wall", territoryId: nWestId },
    { x: bkX + bkW - bkT, y: bkY, w: bkT, h: bkH, height: 74, totalHeight: 74, kind: "bank_wall", territoryId: nWestId },
    { x: bkX, y: bkY + bkH - bkT, w: bkSideW, h: bkT, height: 74, totalHeight: 74, kind: "bank_wall", territoryId: nWestId },
    { x: bkX + bkW - bkSideW, y: bkY + bkH - bkT, w: bkSideW, h: bkT, height: 74, totalHeight: 74, kind: "bank_wall", territoryId: nWestId },
    { x: bkX + bkT, y: bkDivY, w: bkDivSideW, h: 12, height: 52, totalHeight: 52, kind: "bank_wall", territoryId: nWestId },
    { x: bkX + bkW - bkT - bkDivSideW, y: bkDivY, w: bkDivSideW, h: 12, height: 52, totalHeight: 52, kind: "bank_wall", territoryId: nWestId }
  );

  const bank = {
    name: "Tokyo Central Reserve Bank",
    territoryId: nWestId,
    x: bkX, y: bkY, w: bkW, h: bkH,
    doorX: bkX + bkSideW, doorY: bkY + bkH - bkT, doorW: bkDoorW,
    interior: { x: bkX + bkT, y: bkY + bkT, w: bkW - bkT * 2, h: bkH - bkT * 2 },
    vaults: [
      { id: 0, name: "Vault A (Gold Bars)",    lootType: "gold",     x: bkX + 60,        y: bkY + 46 },
      { id: 1, name: "Vault B (Bearer Bonds)", lootType: "bonds",    x: bkX + 132,       y: bkY + 46 },
      { id: 2, name: "Vault C (Cash Stack)",   lootType: "cash",     x: bkX + bkW - 132, y: bkY + 46 },
      { id: 3, name: "Vault D (Diamonds)",     lootType: "diamonds", x: bkX + bkW - 60,  y: bkY + 46 }
    ]
  };

  helipads.push({
    id: helipads.length, name: "Financial Plaza Helipad",
    x: 2450, y: -1460, r: 50, territoryId: nEastId, island: "north"
  });

  const nJewelId = robStores.length;
  const nJewelB = {
    x: 1460, y: -1490, w: 92, h: 70, height: 58, totalHeight: 58,
    kind: "jewelry", robStoreId: nJewelId, tint: "#0369a1",
    neon: { color: "#38bdf8", color2: "#fef08a", bands: 1, verticalSign: false, side: 0 },
    territoryId: nWestId
  };
  buildings.push(nJewelB);
  robStores.push({
    id: nJewelId, kind: "jewelry", lootType: "jewelry", territoryId: nWestId,
    districtName: "Financial West", name: "Imperial Jewelers (Financial West)",
    x: 1506, y: -1455, w: 92, h: 70
  });

  smugglers.push({
    id: smugglers.length, name: "North Docks Smuggler",
    x: 785, y: -1895, territoryId: nWestId, island: "north"
  });

  parkings.push(
    { id: parkings.length, territoryId: nWestId, name: "Bank Plaza Parking", x: 1420, y: -1120, w: 150, h: 68, cx: 1495, cy: -1086, spawnX: 1495, spawnY: -1086, spawnAngle: 0, isPoliceParking: false },
    { id: parkings.length + 1, territoryId: nEastId, name: "Financial East Parking", x: 2230, y: -1120, w: 150, h: 68, cx: 2305, cy: -1086, spawnX: 2305, spawnY: -1086, spawnAngle: Math.PI, isPoliceParking: false }
  );

  const nGasB = { x: 2240, y: -880, w: 100, h: 46, height: 42, totalHeight: 42, kind: "gas_station", roofStyle: "canopy", tint: "#b91c1c", territoryId: nEastId };
  const nGasP = { x: 2240, y: -834, w: 100, h: 58, cx: 2290, cy: -805 };
  buildings.push(nGasB);
  gasStations.push({ id: gasStations.length, territoryId: nEastId, districtName: "Financial East", name: "Reserve Fuel", x: nGasP.cx, y: nGasP.cy, bldg: nGasB, pad: nGasP });

  const nPharmB = { x: 1450, y: -860, w: 92, h: 70, height: 52, totalHeight: 52, kind: "pharmacy", roofStyle: "flat", tint: "#047857", territoryId: nWestId };
  buildings.push(nPharmB);
  pharmacies.push({ id: pharmacies.length, territoryId: nWestId, name: "Financial Pharmacy", x: 1496, y: -825, w: 92, h: 70 });

  const northSkyline = [
    { x: 870,  y: -1780, w: 120, h: 110, height: 220, tid: nWestId },
    { x: 1040, y: -1780, w: 110, h: 100, height: 260, tid: nWestId },
    { x: 1210, y: -1790, w: 130, h: 110, height: 195, tid: nWestId },
    { x: 870,  y: -1580, w: 115, h: 130, height: 245, tid: nWestId },
    { x: 1050, y: -1560, w: 125, h: 115, height: 185, tid: nWestId },
    { x: 1250, y: -1540, w: 120, h: 120, height: 215, tid: nWestId },
    { x: 880,  y: -1350, w: 130, h: 120, height: 175, tid: nWestId },
    { x: 1080, y: -1330, w: 120, h: 110, height: 205, tid: nWestId },
    { x: 880,  y: -1120, w: 125, h: 115, height: 190, tid: nWestId },
    { x: 1080, y: -1080, w: 130, h: 110, height: 165, tid: nWestId },
    { x: 890,  y: -890,  w: 135, h: 115, height: 155, tid: nWestId },
    { x: 1120, y: -870,  w: 130, h: 110, height: 175, tid: nWestId },

    { x: 2240, y: -1790, w: 125, h: 115, height: 235, tid: nEastId },
    { x: 2440, y: -1790, w: 130, h: 110, height: 270, tid: nEastId },
    { x: 2650, y: -1780, w: 130, h: 120, height: 210, tid: nEastId },
    { x: 2820, y: -1760, w: 110, h: 130, height: 185, tid: nEastId },
    { x: 2640, y: -1560, w: 135, h: 125, height: 245, tid: nEastId },
    { x: 2820, y: -1540, w: 115, h: 120, height: 195, tid: nEastId },
    { x: 2640, y: -1340, w: 130, h: 115, height: 220, tid: nEastId },
    { x: 2820, y: -1320, w: 115, h: 115, height: 175, tid: nEastId },
    { x: 2560, y: -1120, w: 130, h: 115, height: 195, tid: nEastId },
    { x: 2760, y: -1100, w: 140, h: 115, height: 165, tid: nEastId },
    { x: 2520, y: -890,  w: 135, h: 115, height: 170, tid: nEastId },
    { x: 2740, y: -880,  w: 140, h: 115, height: 155, tid: nEastId }
  ];
  for (const nb of northSkyline) {
    const t1 = Math.round(nb.height * 0.18);
    buildings.push({
      x: nb.x, y: nb.y, w: nb.w, h: nb.h,
      height: nb.height, totalHeight: nb.height + t1,
      kind: "commercial", roofStyle: "stepped", roofDetail: rng() < 0.6 ? "spire" : "ac",
      tint: pick(COMM_TINTS), tiers: [{ scale: 0.72, height: t1 }],
      neon: { color: pick(NEON_COLORS), color2: pick(NEON_COLORS), bands: 3, verticalSign: true, side: Math.floor(rng() * 4) },
      isDowntown: true, territoryId: nb.tid
    });
  }

  // =========================================================================
  // PART 3: SOUTH ISLAND — INTERNATIONAL AIRPORT (WEST) & SPEEDWAY (EAST)
  // =========================================================================
  const sAirId = territories.length;
  const sTrackId = territories.length + 1;

  territories.push(
    {
      id: sAirId, name: "Tokyo Airfield", zone: "industrial", island: "south",
      isDowntown: false, isCivic: false, income: 35,
      site: { x: 1200, y: 5080 }, center: { x: 1200, y: 5080 },
      poly: [{ x: 532, y: 4312 }, { x: 1900, y: 4312 }, { x: 1900, y: 5848 }, { x: 532, y: 5848 }],
      innerPoly: [{ x: 580, y: 4360 }, { x: 1830, y: 4360 }, { x: 1830, y: 5800 }, { x: 580, y: 5800 }]
    },
    {
      id: sTrackId, name: "Bayshore Speedway", zone: "commercial", island: "south",
      isDowntown: false, isCivic: false, income: 35,
      site: { x: 2600, y: 5080 }, center: { x: 2600, y: 5080 },
      poly: [{ x: 1900, y: 4312 }, { x: 3268, y: 4312 }, { x: 3268, y: 5848 }, { x: 1900, y: 5848 }],
      innerPoly: [{ x: 1970, y: 4360 }, { x: 3220, y: 4360 }, { x: 3220, y: 5800 }, { x: 1970, y: 5800 }]
    }
  );

  const airport = {
    name: "Tokyo International Airport",
    territoryId: sAirId,
    runway: { x: 610, y: 5420, w: 1190, h: 210 },
    apron:  { x: 650, y: 4960, w: 1110, h: 300 },
    taxiways: [
      { x: 740, y: 5260, w: 110, h: 160 },
      { x: 1550, y: 5260, w: 110, h: 160 }
    ],
    terminal: { x: 960, y: 4740, w: 480, h: 150, height: 66, totalHeight: 66, kind: "airport_terminal", tint: "#334155", territoryId: sAirId },
    tower:    { x: 1560, y: 4740, w: 92, h: 92, height: 185, totalHeight: 205, kind: "control_tower", tint: "#475569", territoryId: sAirId },
    hangars: [
      { x: 650, y: 4740, w: 220, h: 150, height: 56, totalHeight: 56, kind: "hangar", tint: "#3b4454", territoryId: sAirId },
      { x: 650, y: 4410, w: 220, h: 130, height: 54, totalHeight: 54, kind: "hangar", tint: "#334155", territoryId: sAirId }
    ]
  };
  buildings.push(airport.terminal, airport.tower, airport.hangars[0], airport.hangars[1]);

  const sElecId = robStores.length;
  const sElecB = {
    x: 1688, y: 4745, w: 94, h: 72, height: 56, totalHeight: 56,
    kind: "electronics", robStoreId: sElecId, tint: "#6d28d9",
    neon: { color: "#c084fc", color2: "#22d3ee", bands: 1, verticalSign: false, side: 0 },
    territoryId: sAirId
  };
  buildings.push(sElecB);
  robStores.push({
    id: sElecId, kind: "electronics", lootType: "electronics", territoryId: sAirId,
    districtName: "Tokyo Airfield", name: "Duty-Free Tech (Airport)",
    x: 1735, y: 4781, w: 94, h: 72
  });

  smugglers.push({
    id: smugglers.length, name: "South Airfield Smuggler",
    x: 585, y: 5755, territoryId: sAirId, island: "south"
  });

  helipads.push({
    id: helipads.length, name: "Airport Tarmac Helipad",
    x: 1590, y: 5110, r: 52, territoryId: sAirId, island: "south"
  });

  parkings.push({
    id: parkings.length, territoryId: sAirId, name: "Airport Parking",
    x: 1020, y: 4430, w: 180, h: 72, cx: 1110, cy: 4466, spawnX: 1110, spawnY: 4466, spawnAngle: 0, isPoliceParking: false
  });

  const sGasB = { x: 1290, y: 4390, w: 100, h: 46, height: 42, totalHeight: 42, kind: "gas_station", roofStyle: "canopy", tint: "#b91c1c", territoryId: sAirId };
  const sGasP = { x: 1290, y: 4436, w: 100, h: 58, cx: 1340, cy: 4465 };
  buildings.push(sGasB);
  gasStations.push({ id: gasStations.length, territoryId: sAirId, districtName: "Tokyo Airfield", name: "Aviation Fuel", x: sGasP.cx, y: sGasP.cy, bldg: sGasB, pad: sGasP });

  const sMechB = { x: 1510, y: 4390, w: 108, h: 58, height: 48, totalHeight: 48, kind: "mechanic", roofStyle: "flat", tint: "#ea580c", territoryId: sAirId };
  const sMechBay = { x: 1510, y: 4448, w: 108, h: 56, cx: 1564, cy: 4476 };
  buildings.push(sMechB);
  mechanics.push({ id: mechanics.length, territoryId: sAirId, districtName: "Tokyo Airfield", name: "Speedway Pit Garage", x: sMechBay.cx, y: sMechBay.cy, bldg: sMechB, bay: sMechBay });

  const raceTrack = {
    name: "Bayshore Oval Speedway",
    territoryId: sTrackId,
    cx: 2600, cy: 5110, halfStraight: 220, radius: 295, halfWidth: 64
  };

  buildings.push(
    { x: 2360, y: 4540, w: 480, h: 86, height: 58, totalHeight: 58, kind: "grandstand", tint: "#334155", territoryId: sTrackId },
    { x: 2360, y: 5590, w: 480, h: 86, height: 58, totalHeight: 58, kind: "grandstand", tint: "#334155", territoryId: sTrackId }
  );

  parkings.push({
    id: parkings.length, territoryId: sTrackId, name: "Speedway Paddock Parking",
    x: 2040, y: 4430, w: 170, h: 72, cx: 2125, cy: 4466, spawnX: 2125, spawnY: 4466, spawnAngle: 0, isPoliceParking: false
  });

  helipads.push({
    id: helipads.length, name: "Speedway Infield Helipad",
    x: 2600, y: 5110, r: 52, territoryId: sTrackId, island: "south"
  });

  // =========================================================================
  // PART 4: STREETLIGHTS ACROSS ALL 3 ISLANDS & BRIDGES
  // =========================================================================
  const MIN_LAMP_DIST_SQ = 175 * 175;
  const tryAddLamp = (lx, ly, angle, color, allowOnHighwayEdge = false) => {
    if (!allowOnHighwayEdge && ly >= highway.corridorMin - 6 && ly <= highway.corridorMax + 6) return;
    for (let i = 0; i < streetlights.length; i++) {
      const dx = streetlights[i].x - lx;
      const dy = streetlights[i].y - ly;
      if (dx * dx + dy * dy < MIN_LAMP_DIST_SQ) return;
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (lx >= b.x - 10 && lx <= b.x + b.w + 10 && ly >= b.y - 10 && ly <= b.y + b.h + 10) return;
    }
    streetlights.push({ id: streetlights.length, x: Math.round(lx), y: Math.round(ly), angle: Number(angle.toFixed(2)), color });
  };

  for (let i = 0; i < highway.sidewalkSegments.length; i++) {
    const seg = highway.sidewalkSegments[i];
    if (!seg.isLotFrontage) continue;
    const usableStart = seg.x1 + 28, usableEnd = seg.x2 - 28;
    if (usableEnd < usableStart) continue;
    const lampY = seg.side === "north" ? (highway.yMin - 7) : (highway.yMax + 7);
    const armAngle = seg.side === "north" ? Math.PI * 0.5 : -Math.PI * 0.5;
    const lampCount = Math.max(1, Math.floor((usableEnd - usableStart) / 210) + 1);
    for (let k = 0; k < lampCount; k++) {
      const frac = lampCount === 1 ? 0.5 : k / (lampCount - 1);
      tryAddLamp(usableStart + (usableEnd - usableStart) * frac, lampY, armAngle, "#e0f2fe", true);
    }
  }

  for (let p = 180; p <= size - 180; p += 260) {
    if (p < northBridge.corridorMin - 30 || p > northBridge.corridorMax + 30) {
      tryAddLamp(p, outerSW - 8, Math.PI * 0.5, "#ffb74d");
      tryAddLamp(p, size - outerSW + 8, -Math.PI * 0.5, "#ffb74d");
    }
    if (p < highway.corridorMin - 30 || p > highway.corridorMax + 30) {
      tryAddLamp(outerSW - 8, p, 0, "#ffb74d");
      tryAddLamp(size - outerSW + 8, p, Math.PI, "#ffb74d");
    }
  }

  for (const br of bridges) {
    for (let by = br.yMin + 70; by <= br.yMax - 70; by += 170) {
      tryAddLamp(br.xMin - 8, by, 0, "#38bdf8", true);
      tryAddLamp(br.xMax + 8, by, Math.PI, "#38bdf8", true);
    }
  }

  for (let ny = -1240; ny <= -580; ny += 200) {
    tryAddLamp(1822, ny, 0, "#f0abfc", true);
    tryAddLamp(1978, ny, Math.PI, "#f0abfc", true);
  }
  for (let nx = 900; nx <= 2900; nx += 280) {
    tryAddLamp(nx, -1870, Math.PI * 0.5, "#f0abfc", true);
    if (nx < 1760 || nx > 2040) tryAddLamp(nx, -590, -Math.PI * 0.5, "#f0abfc", true);
  }

  for (let sy = 4380; sy <= 5120; sy += 210) {
    tryAddLamp(1822, sy, 0, "#fef08a", true);
    tryAddLamp(1978, sy, Math.PI, "#fef08a", true);
  }

  for (let i = 0; i < territories.length; i++) {
    const t = territories[i];
    if (t.island !== "main") continue;
    const ip = t.innerPoly;
    const lampColor = t.isCivic ? "#bae6fd" : t.isDowntown ? "#f0abfc" : t.zone === "commercial" ? "#fef08a" : "#ffb74d";

    for (let e = 0; e < ip.length; e++) {
      const a = ip[e], b = ip[(e + 1) % ip.length];
      if ((Math.abs(a.y - highway.corridorMin) < 3 && Math.abs(b.y - highway.corridorMin) < 3) ||
          (Math.abs(a.y - highway.corridorMax) < 3 && Math.abs(b.y - highway.corridorMax) < 3)) continue;

      const edgeLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (edgeLen < 120) continue;
      const steps = Math.max(1, Math.floor(edgeLen / 220));
      const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
      let nx = -(b.y - a.y) / edgeLen, ny = (b.x - a.x) / edgeLen;
      if ((mx - t.center.x) * nx + (my - t.center.y) * ny < 0) { nx = -nx; ny = -ny; }
      const armAngle = Math.atan2(ny, nx);

      for (let s = 1; s <= steps; s++) {
        const frac = s / (steps + 1);
        tryAddLamp(a.x + (b.x - a.x) * frac + nx * 6, a.y + (b.y - a.y) * frac + ny * 6, armAngle, lampColor);
      }
    }
  }

  const bounds = {
    minX: -highway.exitExtension - 40,
    maxX: size + highway.exitExtension + 40,
    minY: northIsland.yMin - 60,
    maxY: southIsland.yMax + 60
  };
  const spatial = buildSpatialIndex(buildings, bounds, WORLD_CONFIG.spatialCellSize);

  return {
    seed: seedString,
    size,
    bounds,
    islands,
    bridges,
    navZones,
    territories,
    buildings,
    shops,
    dealerships,
    pharmacies,
    gasStations,
    mechanics,
    parkings,
    houses,
    helipads,
    robStores,
    smugglers,
    bank,
    airport,
    raceTrack,
    streetlights,
    policeStation,
    highway,
    perimeter,
    spatial
  };
}

function getTerritoryAt(world, x, y) {
  let best = null;
  let bestD2 = Infinity;

  let wantIsland = "main";
  if (world.islands && y < world.islands.main.yMin - 200) wantIsland = "north";
  else if (world.islands && y > world.islands.main.yMax + 200) wantIsland = "south";

  const wantHalf = (wantIsland === "main" && world.highway) ? (y < world.highway.y ? "north" : "south") : null;

  for (let i = 0; i < world.territories.length; i++) {
    const t = world.territories[i];
    if (t.island && t.island !== wantIsland) continue;
    if (wantHalf && t.half && t.half !== wantHalf) continue;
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
  isOnGrass,
  isOnExitHighway,
  isOnRaceTrack,
  isInsideBank,
  resolveLandBounds,
  pointInPoly,
  pointInRect,
  segmentRectHit,
  segmentCircleHit,
  segmentBoxHit3D,
  segmentCylinderHit3D
};
