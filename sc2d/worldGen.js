// =========================================================================
// sc2d/worldGen.js — Deterministic Procedural 3D Tokyo-Night City Generator
// (Shared by Node.js server & Three.js browser client)
// =========================================================================

const WORLD_CONFIG = {
  size: 3800,             // City interior bounds (0..3800)
  territoryCount: 26,     // Organic Voronoi districts (split North/South of highway)
  roadHalfWidth: 64,      // Full 128px wide avenues (internal & border)
  outerSidewalkWidth: 32, // Sidewalk along the inside of the perimeter wall
  highwayWidth: 140,      // Cross-city West-East exit highway width
  highwaySidewalk: 18,    // Pedestrian strip along both sides of the highway
  highwayExitExt: 280,    // Highway bridge length extending past the seawall over water
  alleyGap: 24,           // Standard gap between buildings
  downtownAlleyGap: 16,   // Tighter Tokyo-style downtown building density
  spatialCellSize: 200    // Spatial grid cell size for O(1) collision lookups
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

// Perpendicular edge inset: uses `hwInset` on the flat highway edge (y === hwY)
// and `roadInset` on all other Voronoi/perimeter road edges.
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

// Extracts the horizontal [x1, x2] span of any polygon edge lying on y === targetY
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

// 3D Ray vs Building Box: (x, y) = 2D map coords, z = vertical height (0 = ground)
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

// 3D Ray vs Vertical Cylinder (Player or Car): (x, y) = 2D map coords, z = vertical height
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

function isOnExitHighway(world, x, y, includeSidewalk = false) {
  const hw = world.highway;
  if (!hw) return false;
  const pad = includeSidewalk ? hw.sidewalk : 0;
  return y >= hw.yMin - pad && y <= hw.yMax + pad;
}

function isOnGrass(world, x, y) {
  if (!world) return false;
  if (isOnExitHighway(world, x, y, true)) return false;
  const perimEdge = (world.perimeter ? world.perimeter.roadOuterEdge : 160);
  if (x < perimEdge || x > world.size - perimEdge || y < perimEdge || y > world.size - perimEdge) return false;

  const terr = getTerritoryAt(world, x, y);
  if (!terr || terr.zone !== "residential") return false;
  if (!pointInPoly(x, y, terr.innerPoly)) return false;

  for (let i = 0; i < world.parkings.length; i++) {
    if (pointInRect(x, y, world.parkings[i])) return false;
  }
  for (let i = 0; i < (world.gasStations || []).length; i++) {
    if (pointInRect(x, y, world.gasStations[i].pad)) return false;
  }
  for (let i = 0; i < (world.mechanics || []).length; i++) {
    if (pointInRect(x, y, world.mechanics[i].bay)) return false;
  }
  return true;
}

function generateWorld(seedString) {
  const rng = mulberry32(hashSeed(seedString));
  const size = WORLD_CONFIG.size;
  const totalCount = WORLD_CONFIG.territoryCount;
  const northCount = Math.floor(totalCount / 2);
  const southCount = totalCount - northCount;
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

  // Perimeter road layout:
  // 0..32: Outer sidewalk inside the seawall
  // 32..160: Full 128px border avenue (Voronoi outer edge sits at 96, inset by 64 -> 160)
  const outerSW = WORLD_CONFIG.outerSidewalkWidth;
  const roadHW = WORLD_CONFIG.roadHalfWidth;
  const voronoiMin = outerSW + roadHW; // 96
  const voronoiMax = size - voronoiMin; // 3704

  // Cross-city West-East exit highway (y = 1900)
  const hwY = Math.round(size * 0.5); // 1900
  const hwHalf = Math.round(WORLD_CONFIG.highwayWidth * 0.5); // 70
  const hwSW = WORLD_CONFIG.highwaySidewalk; // 18
  const hwLotInset = hwHalf + hwSW; // 88 -> North lots end flat at 1812, South lots start flat at 1988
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
    sidewalkSegments: [] // Filled strictly where lots front the highway (leaving all road intersections open!)
  };

  // Seawall perimeter segments (openings at West & East highway exits)
  const wallT = 12;
  const wallH = 16;
  const perimeter = {
    sidewalkWidth: outerSW,
    roadWidth: roadHW * 2,
    roadOuterEdge: outerSW + roadHW * 2, // 160
    wallThickness: wallT,
    wallHeight: wallH,
    waterLevel: -28,
    walls: [
      { x: -wallT, y: -wallT, w: size + wallT * 2, h: wallT, height: wallH },
      { x: -wallT, y: size, w: size + wallT * 2, h: wallT, height: wallH },
      { x: -wallT, y: 0, w: wallT, h: highway.corridorMin, height: wallH },
      { x: -wallT, y: highway.corridorMax, w: wallT, h: size - highway.corridorMax, height: wallH },
      { x: size, y: 0, w: wallT, h: highway.corridorMin, height: wallH },
      { x: size, y: highway.corridorMax, w: wallT, h: size - highway.corridorMax, height: wallH }
    ]
  };

  // Generate North & South Voronoi halves independently so ALL highway-bordering lots are 100% straight along the highway!
  function buildHalfVoronoi(count, minY, maxY, halfLabel) {
    let sites = [];
    const padX = 110;
    const padY = 110;
    for (let i = 0; i < count; i++) {
      sites.push({
        x: voronoiMin + padX + rng() * (voronoiMax - voronoiMin - padX * 2),
        y: minY + padY + rng() * (maxY - minY - padY * 2)
      });
    }
    let cells = buildVoronoiCellsRect(sites, voronoiMin, minY, voronoiMax, maxY);
    // 3 passes of Lloyd relaxation for neat, well-angled intersections along the highway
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
    return cells.map((poly, idx) => ({
      poly,
      site: sites[idx],
      half: halfLabel
    }));
  }

  const northCells = buildHalfVoronoi(northCount, voronoiMin, hwY, "north");
  const southCells = buildHalfVoronoi(southCount, hwY, voronoiMax, "south");
  const allCells = northCells.concat(southCells);

  // Precompute innerPoly, roadEdgePoly & centroids for every cell
  const cellMeta = allCells.map((entry) => {
    const poly = entry.poly;
    if (poly.length < 3) return null;
    const polyCenter = polygonCentroid(poly);
    const innerPoly = insetVoronoiCell(poly, polyCenter.x, polyCenter.y, roadHW, hwY, hwLotInset);
    const roadEdgePoly = insetVoronoiCell(poly, polyCenter.x, polyCenter.y, roadHW, hwY, hwHalf);
    const innerCenter = polygonCentroid(innerPoly);
    return {
      poly,
      site: entry.site,
      half: entry.half,
      innerPoly,
      roadEdgePoly,
      center: { x: Math.round(innerCenter.x), y: Math.round(innerCenter.y) },
      innerArea: innerCenter.area
    };
  });

  // Pick Police HQ district in North half closest to central downtown that comfortably fits HQ + Patrol Parking
  const HQ_W = 186, HQ_H = 128, HQ_LOT_W = 172, HQ_LOT_H = 70, HQ_GAP = 26;
  const HQ_TOTAL_H = HQ_H + HQ_GAP + HQ_LOT_H; // 224
  let policeCellIdx = 0;
  let bestPoliceScore = Infinity;

  for (let i = 0; i < cellMeta.length; i++) {
    const m = cellMeta[i];
    if (!m || m.half !== "north") continue;
    const testRect = {
      x: Math.round(m.center.x - HQ_W * 0.5),
      y: Math.round(m.center.y - HQ_TOTAL_H * 0.5),
      w: HQ_W,
      h: HQ_TOTAL_H
    };
    const fitsClean = rectInsidePoly(testRect, m.innerPoly, 10);
    const dist = Math.hypot(m.center.x - size * 0.5, m.center.y - (hwY - 460));
    const score = dist + (fitsClean ? 0 : 10000 - m.innerArea * 0.01);
    if (score < bestPoliceScore) {
      bestPoliceScore = score;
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

  // Add short outer-sidewalk connector pieces at x = 0..32 and x = size-32..size so bridge sidewalks meet the outer seawall sidewalk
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

    // Extract highway-facing sidewalk segment strictly along this lot's straight frontage
    // Clipped by BOTH innerPoly (y=1812/1988) and roadEdgePoly (y=1830/1970) so sidewalks NEVER poke into connecting side roads!
    const lotY = half === "north" ? highway.corridorMin : highway.corridorMax;
    const roadY = half === "north" ? highway.yMin : highway.yMax;
    const lotSpan = getHorizontalEdgeSpan(innerPoly, lotY, 2.5);
    const roadSpan = getHorizontalEdgeSpan(roadEdgePoly, roadY, 2.5);

    if (lotSpan && roadSpan) {
      const sx1 = Math.round(Math.max(lotSpan.x1, roadSpan.x1) + 2);
      const sx2 = Math.round(Math.min(lotSpan.x2, roadSpan.x2) - 2);
      if (sx2 - sx1 >= 18) {
        highway.sidewalkSegments.push({
          side: half,
          x1: sx1,
          x2: sx2,
          y: half === "north" ? highway.corridorMin : highway.yMax,
          h: hwSW,
          isLotFrontage: true,
          territoryId: territories.length
        });
      }
    }

    const distFromCenter = Math.hypot(center.x - size * 0.5, center.y - size * 0.5);
    let zone = "residential";
    let isDowntown = false;

    if (isPoliceDistrict) {
      zone = "civic";
    } else if (distFromCenter < size * 0.29) {
      zone = "commercial";
      isDowntown = true;
    } else if (distFromCenter > size * 0.41) {
      zone = rng() < 0.50 ? "industrial" : "residential";
    } else {
      const r = rng();
      zone = r < 0.34 ? "commercial" : r < 0.55 ? "industrial" : "residential";
      if (zone === "commercial" && distFromCenter < size * 0.36) isDowntown = true;
    }

    let name = "";
    if (isPoliceDistrict) {
      name = "Central Police HQ";
    } else {
      for (let tries = 0; tries < 24; tries++) {
        const candidate = pick(DISTRICT_PREFIX) + " " + pick(DISTRICT_SUFFIX);
        if (!usedNames.has(candidate)) {
          name = candidate;
          usedNames.add(candidate);
          break;
        }
      }
      if (!name) name = "Sector " + (territories.length + 1);
    }

    let minX = size, minY = size, maxX = 0, maxY = 0;
    for (const p of innerPoly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    const terrId = territories.length;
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
          x, y, w: bldgW, h: bldgH,
          height: hVal,
          totalHeight: hVal,
          kind,
          roofStyle: kind === "gas_station" ? "canopy" : "flat",
          roofDetail: kind === "gas_station" ? "fuel_sign" : "garage_sign",
          tint: kind === "gas_station" ? "#b91c1c" : "#ea580c",
          territoryId: terrId
        };

        const padRect = {
          x, y: y + bldgH, w: bldgW, h: padDepth,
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
      const wt = 14, doorW = 64;
      const sideWallW = Math.floor((HQ_W - doorW) * 0.5);

      let sx = Math.round(center.x - HQ_W * 0.5);
      let sy = Math.round(center.y - HQ_TOTAL_H * 0.5);

      // Fine-search inside innerPoly if centered placement is slightly tight
      if (!rectInsidePoly({ x: sx, y: sy, w: HQ_W, h: HQ_TOTAL_H }, innerPoly, 8)) {
        outerSearch:
        for (let dy = -120; dy <= 120; dy += 24) {
          for (let dx = -120; dx <= 120; dx += 24) {
            const tx = sx + dx, ty = sy + dy;
            if (rectInsidePoly({ x: tx, y: ty, w: HQ_W, h: HQ_TOTAL_H }, innerPoly, 8)) {
              sx = tx; sy = ty;
              break outerSearch;
            }
          }
        }
      }

      buildings.push(
        { x: sx, y: sy, w: HQ_W, h: wt, height: 44, totalHeight: 44, kind: "police_wall", territoryId: terrId },
        { x: sx, y: sy, w: wt, h: HQ_H, height: 44, totalHeight: 44, kind: "police_wall", territoryId: terrId },
        { x: sx + HQ_W - wt, y: sy, w: wt, h: HQ_H, height: 44, totalHeight: 44, kind: "police_wall", territoryId: terrId },
        { x: sx, y: sy + HQ_H - wt, w: sideWallW, h: wt, height: 44, totalHeight: 44, kind: "police_wall", territoryId: terrId },
        { x: sx + HQ_W - sideWallW, y: sy + HQ_H - wt, w: sideWallW, h: wt, height: 44, totalHeight: 44, kind: "police_wall", territoryId: terrId }
      );

      policeStation = {
        territoryId: terrId,
        name: "Central Police HQ",
        x: sx, y: sy, w: HQ_W, h: HQ_H,
        doorX: sx + sideWallW,
        doorY: sy + HQ_H - wt,
        doorW,
        interior: { x: sx + wt, y: sy + wt, w: HQ_W - wt * 2, h: HQ_H - wt * 2 }
      };

      const px = Math.round(sx + (HQ_W - HQ_LOT_W) * 0.5);
      const py = sy + HQ_H + HQ_GAP;

      parkings.push({
        id: parkings.length,
        territoryId: terrId,
        name: "Police HQ Parking",
        x: px, y: py, w: HQ_LOT_W, h: HQ_LOT_H,
        cx: px + HQ_LOT_W * 0.5,
        cy: py + HQ_LOT_H * 0.5,
        spawnX: px + HQ_LOT_W * 0.5,
        spawnY: py + HQ_LOT_H * 0.5,
        spawnAngle: 0,
        isPoliceParking: true
      });

      localBlocked.push({
        x: Math.min(sx, px) - 22,
        y: sy - 20,
        w: Math.max(HQ_W, HQ_LOT_W) + 44,
        h: HQ_TOTAL_H + 42
      });

      const civicGas = tryPlaceDriveInPOI("gas_station", 96, 46, 56, 24);
      if (civicGas) {
        gasStations.push({
          id: gasStations.length,
          territoryId: terrId,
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
      if (terrId % 2 === 0 || zone === "commercial") {
        for (let pa = 0; pa < 24; pa++) {
          const pw = 132, ph = 64;
          const px = Math.floor(minX + rng() * Math.max(1, maxX - minX - pw));
          const py = Math.floor(minY + rng() * Math.max(1, maxY - minY - ph));
          const lotRect = { x: px, y: py, w: pw, h: ph };
          if (!canPlace(lotRect, 16, false)) continue;

          localBlocked.push(lotRect);
          parkings.push({
            id: parkings.length,
            territoryId: terrId,
            name: "Parking (" + name + ")",
            x: px, y: py, w: pw, h: ph,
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

      // 3. Dedicated Gas Stations & Mechanic Shops
      const wantGas = (zone === "commercial" && gasStations.length < 7 && terrId % 2 === 1) ||
                      (zone === "industrial" && gasStations.length < 7) ||
                      (zone === "residential" && gasStations.length < 6 && terrId % 4 === 0);
      if (wantGas) {
        const res = tryPlaceDriveInPOI("gas_station", 98, 46, 58, 28);
        if (res) {
          gasStations.push({
            id: gasStations.length,
            territoryId: terrId,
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
                           (zone === "commercial" && mechanics.length < 6 && terrId % 2 === 0);
      if (wantMechanic) {
        const res = tryPlaceDriveInPOI("mechanic", 104, 58, 54, 28);
        if (res) {
          mechanics.push({
            id: mechanics.length,
            territoryId: terrId,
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

    // 4. Fill districts with Shops, Dealerships, Pharmacies & dense Tokyo-style Downtown towers
    let hasShopHere = false;
    let hasDealerHere = false;
    let hasPharmacyHere = false;

    const localGap = isDowntown ? WORLD_CONFIG.downtownAlleyGap : WORLD_CONFIG.alleyGap;
    const attempts = isPoliceDistrict ? 18 : isDowntown ? 85 : zone === "residential" ? 56 : zone === "commercial" ? 54 : 36;
    const maxBuildings = isPoliceDistrict ? 3 : isDowntown ? 18 : zone === "residential" ? 13 : zone === "commercial" ? 12 : 8;
    let builtCount = 0;

    for (let a = 0; a < attempts && builtCount < maxBuildings; a++) {
      let w, h, kind, height, roofStyle = "flat", roofDetail = "none", tint = "#475569", roofTint = "#5b3a29";
      let tiers = null;
      let neon = null;
      let tryCompound = false;

      if (isPoliceDistrict) {
        if (!hasPharmacyHere) {
          w = 90; h = 68; kind = "pharmacy"; height = 52; tint = "#047857";
        } else {
          w = 68 + Math.floor(rng() * 38);
          h = 58 + Math.floor(rng() * 34);
          kind = "commercial";
          height = 85 + Math.floor(rng() * 75);
          tint = pick(COMM_TINTS);
          roofDetail = rng() < 0.5 ? "ac" : "none";
          neon = { color: pick(NEON_COLORS), color2: pick(NEON_COLORS), bands: 1, verticalSign: true, side: Math.floor(rng() * 4) };
        }
      } else if (zone === "industrial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 0) {
          w = 118; h = 80; kind = "dealership"; height = 56; tint = "#0e7490";
        } else {
          w = 95 + Math.floor(rng() * 88);
          h = 72 + Math.floor(rng() * 72);
          kind = "industry";
          height = 50 + Math.floor(rng() * 44);
          tint = pick(IND_TINTS);
          roofStyle = rng() < 0.45 ? "sawtooth" : "flat";
          roofDetail = rng() < 0.45 ? "stacks" : rng() < 0.75 ? "silos" : "ac";
          tryCompound = rng() < 0.36;
        }
      } else if (zone === "commercial") {
        if (!hasDealerHere && dealerships.length < 3 && a === 0) {
          w = 118; h = 80; kind = "dealership"; height = 56; tint = "#0e7490";
        } else if (!hasPharmacyHere && pharmacies.length < 6 && a === 1) {
          w = 92; h = 70; kind = "pharmacy"; height = 52; tint = "#047857";
        } else if (!hasShopHere && a <= 3) {
          w = 94; h = 74; kind = "shop"; height = 54; tint = "#b45309";
        } else {
          const isSkyscraper = rng() < (isDowntown ? 0.58 : 0.34);
          if (isSkyscraper) {
            w = 54 + Math.floor(rng() * 52);
            h = 54 + Math.floor(rng() * 52);
            height = isDowntown ? (175 + Math.floor(rng() * 145)) : (135 + Math.floor(rng() * 100));
            roofStyle = "stepped";
            roofDetail = rng() < 0.7 ? "spire" : "helipad";
            tiers = [
              { scale: 0.74, height: Math.round(height * 0.20) },
              { scale: 0.46, height: Math.round(height * 0.14) }
            ];
          } else {
            w = 48 + Math.floor(rng() * 62);
            h = 46 + Math.floor(rng() * 56);
            height = isDowntown ? (90 + Math.floor(rng() * 85)) : (66 + Math.floor(rng() * 65));
            roofDetail = rng() < 0.5 ? "ac" : "none";
            tryCompound = rng() < 0.34;
          }
          kind = "commercial";
          tint = pick(COMM_TINTS);

          if (isDowntown || rng() < 0.45) {
            neon = {
              color: pick(NEON_COLORS),
              color2: pick(NEON_COLORS),
              bands: isDowntown ? (isSkyscraper ? 3 : 2) : 1,
              verticalSign: isDowntown ? (rng() < 0.85) : (rng() < 0.35),
              side: Math.floor(rng() * 4)
            };
          }
        }
      } else {
        if (!hasPharmacyHere && pharmacies.length < 6 && terrId % 3 === 1 && a === 0) {
          w = 88; h = 66; kind = "pharmacy"; height = 50; tint = "#047857";
        } else {
          const rType = rng();
          if (rType < 0.28) {
            w = 64 + Math.floor(rng() * 56);
            h = 56 + Math.floor(rng() * 46);
            kind = "apartment";
            height = 88 + Math.floor(rng() * 90);
            tint = pick(APT_TINTS);
            roofStyle = rng() < 0.3 ? "stepped" : "flat";
            roofDetail = rng() < 0.55 ? "water_tank" : "ac";
            if (roofStyle === "stepped") tiers = [{ scale: 0.72, height: 24 }];
            tryCompound = roofStyle === "flat" && rng() < 0.32;
          } else {
            const sizeRoll = rng();
            if (sizeRoll < 0.35) {
              w = 48 + Math.floor(rng() * 18); h = 44 + Math.floor(rng() * 16); height = 34 + Math.floor(rng() * 8);
            } else if (sizeRoll < 0.75) {
              w = 60 + Math.floor(rng() * 24); h = 52 + Math.floor(rng() * 22); height = 40 + Math.floor(rng() * 12);
            } else {
              w = 76 + Math.floor(rng() * 24); h = 58 + Math.floor(rng() * 24); height = 46 + Math.floor(rng() * 14);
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

      let totalHeight = height;
      if (kind === "house") totalHeight += 15;
      else if (Array.isArray(tiers)) {
        for (const tr of tiers) totalHeight += tr.height;
      }

      const rect = {
        x, y, w, h, height, totalHeight, kind, roofStyle, roofDetail, tint, roofTint, tiers, neon,
        isDowntown, territoryId: terrId
      };

      if (!canPlace(rect, localGap, isPoliceDistrict)) continue;

      // Optional L-shaped or T-shaped wing
      let wingRect = null;
      if (tryCompound && kind !== "house") {
        const gId = nextGroupId++;
        rect.groupId = gId;
        const wingW = Math.max(34, Math.floor(w * (0.45 + rng() * 0.25)));
        const wingH = Math.max(34, Math.floor(h * (0.45 + rng() * 0.25)));
        const side = Math.floor(rng() * 4);
        let wx = x, wy = y;
        if (side === 0) { wx = x + w - 4; wy = y + (rng() < 0.5 ? 0 : Math.max(0, h - wingH)); }
        else if (side === 1) { wx = x - wingW + 4; wy = y + (rng() < 0.5 ? 0 : Math.max(0, h - wingH)); }
        else if (side === 2) { wx = x + (rng() < 0.5 ? 0 : Math.max(0, w - wingW)); wy = y + h - 4; }
        else { wx = x + (rng() < 0.5 ? 0 : Math.max(0, w - wingW)); wy = y - wingH + 4; }

        const wingHVal = Math.max(38, Math.round(height * (0.65 + rng() * 0.24)));
        const candidateWing = {
          x: Math.floor(wx), y: Math.floor(wy), w: wingW, h: wingH,
          height: wingHVal, totalHeight: wingHVal,
          kind, roofStyle: "flat", roofDetail: "none", tint, roofTint, tiers: null,
          neon: isDowntown ? { color: pick(NEON_COLORS), color2: pick(NEON_COLORS), bands: 1, verticalSign: false, side: 0 } : null,
          isDowntown, territoryId: terrId, groupId: gId, isWing: true
        };
        if (canPlace(candidateWing, localGap, isPoliceDistrict)) {
          wingRect = candidateWing;
        }
      }

      localBlocked.push(rect);
      if (wingRect) localBlocked.push(wingRect);

      if (kind === "house") {
        const houseId = "h_" + houses.length;
        const dailyRent = Math.max(80, Math.min(180, 60 + Math.round((w * h) / 450) * 10));
        rect.houseId = houseId;
        rect.rentPrice = dailyRent;
        rect.dailyRent = dailyRent;
        houses.push({
          id: houseId,
          territoryId: terrId,
          districtName: name,
          x, y, w, h,
          cx: x + w * 0.5,
          cy: y + h * 0.5,
          rentPrice: dailyRent,
          dailyRent
        });
      } else if (kind === "shop") {
        hasShopHere = true;
        shops.push({ id: shops.length, territoryId: terrId, name: "Ammu-Street (" + name + ")", x: x + w * 0.5, y: y + h * 0.5, w, h });
      } else if (kind === "dealership") {
        hasDealerHere = true;
        dealerships.push({ id: dealerships.length, territoryId: terrId, name: "Auto Motors (" + name + ")", x: x + w * 0.5, y: y + h * 0.5, w, h });
      } else if (kind === "pharmacy") {
        hasPharmacyHere = true;
        pharmacies.push({ id: pharmacies.length, territoryId: terrId, name: "City Pharmacy (" + name + ")", x: x + w * 0.5, y: y + h * 0.5, w, h });
      }

      buildings.push(rect);
      if (wingRect) buildings.push(wingRect);
      builtCount++;
    }

    territories.push({
      id: terrId,
      name,
      zone,
      half,
      isDowntown,
      isCivic: isPoliceDistrict,
      income,
      site,
      center,
      poly: poly.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      innerPoly: innerPoly.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
    });
  }

  // 5. Streetlights respecting ALL road intersections!
  const MIN_LAMP_DIST_SQ = 175 * 175;
  const tryAddLamp = (lx, ly, angle, color, allowOnHighwayEdge = false) => {
    if (lx < 14 || lx > size - 14 || ly < 14 || ly > size - 14) return;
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
    streetlights.push({
      id: streetlights.length,
      x: Math.round(lx),
      y: Math.round(ly),
      angle: Number(angle.toFixed(2)),
      color
    });
  };

  // A. Cross-city highway lamps: ONLY placed on actual lot-frontage sidewalk segments (zero lamps in road intersections!)
  for (let i = 0; i < highway.sidewalkSegments.length; i++) {
    const seg = highway.sidewalkSegments[i];
    if (!seg.isLotFrontage) continue;

    const marginEnd = 28;
    const usableStart = seg.x1 + marginEnd;
    const usableEnd = seg.x2 - marginEnd;
    const usableLen = usableEnd - usableStart;
    if (usableLen < 0) continue;

    const lampY = seg.side === "north" ? (highway.yMin - 7) : (highway.yMax + 7);
    const armAngle = seg.side === "north" ? Math.PI * 0.5 : -Math.PI * 0.5;
    const lampCount = Math.max(1, Math.floor(usableLen / 210) + 1);

    for (let k = 0; k < lampCount; k++) {
      const frac = lampCount === 1 ? 0.5 : k / (lampCount - 1);
      const lx = usableStart + usableLen * frac;
      tryAddLamp(lx, lampY, armAngle, "#e0f2fe", true);
    }
  }

  // B. Outer perimeter sidewalk lamps (skipping highway exit openings)
  for (let p = 180; p <= size - 180; p += 260) {
    tryAddLamp(p, outerSW - 8, Math.PI * 0.5, "#ffb74d");
    tryAddLamp(p, size - outerSW + 8, -Math.PI * 0.5, "#ffb74d");
    if (p < highway.corridorMin - 30 || p > highway.corridorMax + 30) {
      tryAddLamp(outerSW - 8, p, 0, "#ffb74d");
      tryAddLamp(size - outerSW + 8, p, Math.PI, "#ffb74d");
    }
  }

  // C. Internal Voronoi district curb lamps (skipping highway-fronting edges already lit in step A)
  for (let i = 0; i < territories.length; i++) {
    const t = territories[i];
    const ip = t.innerPoly;
    const lampColor = t.isCivic ? "#bae6fd" : t.isDowntown ? "#f0abfc" : t.zone === "commercial" ? "#fef08a" : "#ffb74d";

    for (let e = 0; e < ip.length; e++) {
      const a = ip[e];
      const b = ip[(e + 1) % ip.length];

      // Skip highway-bordering edge (handled cleanly by sidewalkSegments above)
      const isNorthHwEdge = Math.abs(a.y - highway.corridorMin) < 3 && Math.abs(b.y - highway.corridorMin) < 3;
      const isSouthHwEdge = Math.abs(a.y - highway.corridorMax) < 3 && Math.abs(b.y - highway.corridorMax) < 3;
      if (isNorthHwEdge || isSouthHwEdge) continue;

      const edgeLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (edgeLen < 120) continue;

      const steps = Math.max(1, Math.floor(edgeLen / 220));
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
    highway,
    perimeter,
    spatial
  };
}

function getTerritoryAt(world, x, y) {
  let best = null;
  let bestD2 = Infinity;
  const wantHalf = world.highway ? (y < world.highway.y ? "north" : "south") : null;

  for (let i = 0; i < world.territories.length; i++) {
    const t = world.territories[i];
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
  pointInPoly,
  pointInRect,
  segmentRectHit,
  segmentCircleHit,
  segmentBoxHit3D,
  segmentCylinderHit3D
};
