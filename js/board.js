// Hexstead board generation: hex tiles, corner (vertex) and side (edge) graph, harbors.
export const RES = ['timber', 'clay', 'wool', 'grain', 'ore'];
export const RES_INFO = {
  timber: { name: 'Timber', icon: '🪵', color: '#3f7d3a' },
  clay:   { name: 'Brick',  icon: '🧱', color: '#b65a35' },
  wool:   { name: 'Wool',   icon: '🐑', color: '#9cc65b' },
  grain:  { name: 'Grain',  icon: '🌾', color: '#e8bf3c' },
  ore:    { name: 'Ore',    icon: '🪨', color: '#8a8f99' },
};
export const TERRAIN = {
  forest:    { name: 'Forest',    res: 'timber' },
  hills:     { name: 'Brickfields', res: 'clay' },
  pasture:   { name: 'Pasture',   res: 'wool' },
  fields:    { name: 'Fields',    res: 'grain' },
  mountains: { name: 'Mountains', res: 'ore' },
  desert:    { name: 'Dunes',     res: null },
};

export const MAPS = {
  standard: {
    name: 'Standard Isle', rows: [3, 4, 5, 4, 3],
    terrain: { forest: 4, pasture: 4, fields: 4, hills: 3, mountains: 3, desert: 1 },
    tokens: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12],
    harbors: ['any', 'any', 'any', 'any', 'timber', 'clay', 'wool', 'grain', 'ore'],
    bank: 19,
    dev: { militia: 14, landmark: 5, roadwork: 2, windfall: 2, monopoly: 2 },
  },
  extended: {
    name: 'Great Isle', rows: [3, 4, 5, 6, 5, 4, 3],
    terrain: { forest: 6, pasture: 6, fields: 6, hills: 5, mountains: 5, desert: 2 },
    tokens: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12],
    harbors: ['any', 'any', 'any', 'any', 'any', 'timber', 'clay', 'wool', 'wool', 'grain', 'ore'],
    bank: 24,
    dev: { militia: 20, landmark: 5, roadwork: 3, windfall: 3, monopoly: 3 },
  },
};

// Hand-built preset layouts (terrain letters per row, tokens in reading order skipping dunes).
// F forest, H clay pits, P pasture, G fields, M mountains, D dunes
export const PRESETS = {
  standard: [
    { id: 'starter', name: 'Starter Shores',
      layout: ['MPF', 'GHPH', 'GFDFM', 'FMGP', 'HGP'],
      tokens: [10, 2, 9, 12, 6, 4, 10, 9, 11, 3, 8, 8, 3, 4, 5, 5, 6, 11],
      harbors: ['any', 'wool', 'any', 'ore', 'any', 'grain', 'clay', 'any', 'timber'] },
    { id: 'evenkeel', name: 'Even Keel',
      layout: ['MDP', 'MGHP', 'FPPGF', 'GFMG', 'HFH'],
      tokens: [6, 8, 11, 5, 10, 3, 6, 4, 9, 5, 4, 10, 3, 12, 11, 2, 9, 8],
      harbors: ['clay', 'timber', 'any', 'grain', 'wool', 'any', 'any', 'ore', 'any'] },
    { id: 'highland', name: 'Highland Ring',
      layout: ['FMH', 'FPGF', 'PGMGD', 'PFPH', 'GMH'],
      tokens: [4, 5, 6, 8, 3, 11, 10, 9, 11, 12, 5, 6, 4, 2, 3, 10, 8, 9],
      harbors: ['ore', 'any', 'any', 'grain', 'wool', 'any', 'any', 'clay', 'timber'] },
    { id: 'market', name: 'Market Coast',
      layout: ['PGD', 'FGHH', 'HFMGF', 'PMGP', 'PFM'],
      tokens: [4, 8, 6, 12, 11, 5, 11, 4, 8, 3, 6, 10, 2, 5, 10, 9, 3, 9],
      harbors: ['timber', 'clay', 'grain', 'ore', 'any', 'any', 'any', 'wool', 'any'] },
    { id: 'crossroads', name: 'Crossroads',
      layout: ['FGH', 'FHFP', 'PMDGP', 'HGFM', 'GPM'],
      tokens: [5, 9, 10, 8, 11, 3, 5, 4, 3, 2, 8, 6, 9, 10, 12, 11, 4, 6],
      harbors: ['any', 'any', 'wool', 'grain', 'ore', 'timber', 'any', 'clay', 'any'] },
  ],
  extended: [
    { id: 'starter', name: 'Great Commons',
      layout: ['MFH', 'MFHP', 'HGPDM', 'GFMDHP', 'PMPGF', 'GFPG', 'GFH'],
      tokens: [6, 11, 8, 3, 5, 2, 3, 5, 8, 9, 4, 4, 12, 11, 10, 6, 10, 6, 9, 5, 3, 4, 2, 10, 12, 9, 8, 11],
      harbors: ['any', 'any', 'timber', 'any', 'wool', 'any', 'wool', 'grain', 'any', 'clay', 'ore'] },
    { id: 'longcoast', name: 'Long Coast',
      layout: ['HGM', 'PDHG', 'FFPHG', 'PGMFMF', 'MGFPP', 'FDMG', 'HPH'],
      tokens: [9, 8, 10, 5, 3, 6, 3, 8, 10, 4, 11, 11, 2, 3, 6, 12, 6, 9, 12, 5, 11, 4, 4, 9, 8, 2, 5, 10],
      harbors: ['any', 'wool', 'any', 'grain', 'any', 'ore', 'any', 'timber', 'wool', 'any', 'clay'] },
    { id: 'twindunes', name: 'Twin Dunes',
      layout: ['PPF', 'DMGP', 'HHFGP', 'MGPDFP', 'FGFMH', 'HHGG', 'MMF'],
      tokens: [6, 10, 8, 12, 3, 11, 11, 9, 5, 6, 4, 9, 12, 10, 10, 5, 4, 5, 3, 11, 8, 8, 2, 6, 4, 3, 9, 2],
      harbors: ['any', 'any', 'wool', 'any', 'any', 'clay', 'wool', 'any', 'ore', 'grain', 'timber'] },
  ],
};
const LETTER = { F: 'forest', H: 'hills', P: 'pasture', G: 'fields', M: 'mountains', D: 'desert' };

export const PIPS = n => (n ? 6 - Math.abs(7 - n) : 0);

export function makeRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle(arr, rnd) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Build the geometric graph for a row layout.
const W = Math.sqrt(3);
function rowCenters(rows) {
  const out = [], n = rows.length;
  rows.forEach((L, i) => { for (let j = 0; j < L; j++) out.push({ row: i, col: j, x: (j - (L - 1) / 2) * W, y: (i - (n - 1) / 2) * 1.5 }); });
  return out;
}
function gridCenters(R, C) {
  const out = [];
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) out.push({ row: i, col: j, x: (j + (i % 2 ? 0.5 : 0) - (C - 0.5) / 2) * W, y: (i - (R - 1) / 2) * 1.5 });
  return out;
}
export function layoutCenters(layout) { return layout.type === 'grid' ? gridCenters(layout.R, layout.C) : rowCenters(layout.rows); }
function buildGeometry(layout) {
  const hexes = [];
  const vmap = new Map();
  const vertices = [];
  const edges = [];
  const emap = new Map();
  for (const c of layoutCenters(layout)) hexes.push({ id: hexes.length, row: c.row, col: c.col, x: c.x, y: c.y, terrain: null, token: null, vertices: [], edges: [] });
  const vkey = (x, y) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
  for (const h of hexes) {
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 180) * (60 * k - 90);
      const x = h.x + Math.cos(a), y = h.y + Math.sin(a);
      const key = vkey(x, y);
      let v = vmap.get(key);
      if (v === undefined) {
        v = vertices.length;
        vmap.set(key, v);
        vertices.push({ id: v, x, y, hexes: [], adj: [], edges: [], harbor: null });
      }
      vertices[v].hexes.push(h.id);
      h.vertices.push(v);
    }
    for (let k = 0; k < 6; k++) {
      const a = h.vertices[k], b = h.vertices[(k + 1) % 6];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      let e = emap.get(key);
      if (e === undefined) {
        e = edges.length;
        emap.set(key, e);
        edges.push({ id: e, v: [Math.min(a, b), Math.max(a, b)], hexes: [] });
        vertices[a].adj.push(b); vertices[b].adj.push(a);
        vertices[a].edges.push(e); vertices[b].edges.push(e);
      }
      edges[e].hexes.push(h.id);
      h.edges.push(e);
    }
  }
  // neighbors
  for (const h of hexes) {
    const set = new Set();
    for (const e of h.edges) for (const o of edges[e].hexes) if (o !== h.id) set.add(o);
    h.neighbors = [...set];
  }
  return { hexes, vertices, edges };
}

const isLandT = t => t && t !== 'sea' && t !== 'fog';
// Coastal edges (land on one side, sea/edge on the other) sorted around the island so harbors spread out.
function coastByAngle(g, landSet) {
  const coast = g.edges.filter(e => {
    const l = e.hexes.filter(h => landSet.has(h)).length;
    return l === 1 && (e.hexes.length === 1 || e.hexes.some(h => g.hexes[h].terrain === 'sea'));
  });
  let cx = 0, cy = 0; for (const h of landSet) { cx += g.hexes[h].x; cy += g.hexes[h].y; } cx /= landSet.size; cy /= landSet.size;
  const ang = e => { const a = g.vertices[e.v[0]], b = g.vertices[e.v[1]]; return Math.atan2((a.y + b.y) / 2 - cy, (a.x + b.x) / 2 - cx); };
  return coast.sort((a, b) => ang(a) - ang(b));
}
function coastalEdgesInOrder(g) {
  const coast = g.edges.filter(e => e.hexes.length === 1);
  // walk the perimeter so harbors are spread evenly
  const byVertex = new Map();
  for (const e of coast) for (const v of e.v) {
    if (!byVertex.has(v)) byVertex.set(v, []);
    byVertex.get(v).push(e);
  }
  // start at top-most-left edge
  coast.sort((a, b) => {
    const ma = (g.vertices[a.v[0]].y + g.vertices[a.v[1]].y), mb = (g.vertices[b.v[0]].y + g.vertices[b.v[1]].y);
    return ma - mb || (g.vertices[a.v[0]].x + g.vertices[a.v[1]].x) - (g.vertices[b.v[0]].x + g.vertices[b.v[1]].x);
  });
  const ordered = [coast[0]];
  const used = new Set([coast[0].id]);
  let cur = coast[0], tip = cur.v[1];
  // walk clockwise-ish: choose next edge sharing tip
  if (g.vertices[cur.v[0]].x > g.vertices[cur.v[1]].x) tip = cur.v[0];
  while (ordered.length < coast.length) {
    const next = byVertex.get(tip).find(e => !used.has(e.id));
    if (!next) break;
    used.add(next.id); ordered.push(next);
    tip = next.v[0] === tip ? next.v[1] : next.v[0];
  }
  return ordered;
}

function numbersOk(g, hexes) {
  for (const h of hexes) {
    if (h.token === 6 || h.token === 8) {
      for (const n of h.neighbors) {
        const t = hexes[n].token;
        if (t === 6 || t === 8) return false;
      }
    }
    if (h.token === 2 || h.token === 12) {
      for (const n of h.neighbors) {
        const t = hexes[n].token;
        if (t === h.token) return false;
      }
    }
  }
  return true;
}

// Hex ids from the outer ring inward, counter-clockwise, starting at one of the six corners.
function spiralOrder(g, corner) {
  const cx = g.hexes.reduce((a, h) => a + h.x, 0) / g.hexes.length, cy = g.hexes.reduce((a, h) => a + h.y, 0) / g.hexes.length;
  const ring = h => Math.round(Math.max(Math.abs(h.y - cy) / 1.5, (Math.abs(h.x - cx) + Math.abs(h.y - cy) / 1.5 * (Math.sqrt(3) / 2)) / Math.sqrt(3)));
  const maxR = Math.max(...g.hexes.map(ring));
  const out = [];
  for (let r = maxR; r >= 0; r--) {
    const hs = g.hexes.filter(h => ring(h) === r);
    if (r === 0) { out.push(...hs.map(h => h.id)); continue; }
    const ang = h => { let a = Math.atan2(-(h.y - cy), h.x - cx) - (Math.PI / 3) * corner - Math.PI / 6; while (a < 0) a += Math.PI * 2; while (a >= Math.PI * 2) a -= Math.PI * 2; return a; };
    hs.sort((a, b) => ang(a) - ang(b));
    out.push(...hs.map(h => h.id));
  }
  return out;
}

// Lower is fairer: penalises clumped terrain, lopsided resource odds and hot corners.
export function balanceScore(g, hexes = g.hexes) {
  let pen = 0;
  const land = hexes.filter(h => TERRAIN[h.terrain] && TERRAIN[h.terrain].res !== undefined && h.terrain !== 'sea' && h.terrain !== 'fog');
  // same number side by side
  for (const h of land) if (h.token) for (const n of h.neighbors) if (hexes[n].token === h.token) pen += 6;
  // clumps of one terrain
  for (const h of land) {
    if (h.terrain === 'desert') continue;
    const same = h.neighbors.filter(n => hexes[n].terrain === h.terrain).length;
    if (same >= 2) pen += 4 * (same - 1);
  }
  // each resource should have similar odds per tile
  const tot = {}, cnt = {};
  for (const h of land) { const r = TERRAIN[h.terrain].res; if (!r || !h.token) continue; tot[r] = (tot[r] || 0) + PIPS(h.token); cnt[r] = (cnt[r] || 0) + 1; }
  const avgs = Object.keys(tot).map(r => tot[r] / cnt[r]);
  const mean = avgs.reduce((a, b) => a + b, 0) / (avgs.length || 1);
  for (const a of avgs) pen += 8 * (a - mean) ** 2;
  // a resource whose tiles all sit on weak numbers
  for (const r of Object.keys(tot)) if (tot[r] / cnt[r] < 2.4) pen += 6;
  // corners that are too rich
  if (g && g.vertices) for (const v of g.vertices) {
    const p = v.hexes.reduce((a, id) => a + PIPS(hexes[id].token), 0);
    if (p > 11) pen += (p - 11) * 3;
    const hot = v.hexes.filter(id => hexes[id].token === 6 || hexes[id].token === 8).length;
    if (hot >= 2) pen += 10;
  }
  return pen;
}

export function generateBoard({ mapType = 'standard', mode = 'random', presetId, seed = 1 }) {
  const spec = MAPS[mapType];
  const rnd = makeRng(seed);
  const g = buildGeometry({ type: 'rows', rows: spec.rows });
  let harborTypes;
  let name = spec.name;
  const preset = mode === 'preset' ? (PRESETS[mapType].find(p => p.id === presetId) || PRESETS[mapType][0]) : null;
  if (preset) {
    name = preset.name;
    const letters = preset.layout.join('').split('');
    let t = 0;
    g.hexes.forEach((h, i) => {
      h.terrain = LETTER[letters[i]];
      h.token = h.terrain === 'desert' ? null : preset.tokens[t++];
    });
    harborTypes = preset.harbors.slice();
  } else if (mode === 'spiral' && mapType === 'standard') {
    // rulebook-style variable setup: shuffled terrain, numbers laid in a spiral from a corner
    const bag = [];
    for (const [k, c] of Object.entries(spec.terrain)) for (let i = 0; i < c; i++) bag.push(k);
    shuffle(bag, rnd);
    g.hexes.forEach((h, i) => { h.terrain = bag[i]; });
    const order = spiralOrder(g, Math.floor(rnd() * 6));
    const seq = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
    let t = 0;
    for (const id of order) g.hexes[id].token = g.hexes[id].terrain === 'desert' ? null : seq[t++];
    harborTypes = shuffle(spec.harbors.slice(), rnd);
  } else {
    const bag = [];
    for (const [k, c] of Object.entries(spec.terrain)) for (let i = 0; i < c; i++) bag.push(k);
    // 'balanced' keeps the best of many legal shuffles; 'wild' takes the first legal one
    let best = null, bestScore = Infinity, found = 0;
    const want = mode === 'wild' ? 1 : 250;
    for (let attempt = 0; attempt < 20000 && found < want; attempt++) {
      shuffle(bag, rnd);
      g.hexes.forEach((h, i) => { h.terrain = bag[i]; });
      const toks = shuffle(spec.tokens.slice(), rnd);
      let t = 0;
      g.hexes.forEach(h => { h.token = h.terrain === 'desert' ? null : toks[t++]; });
      if (!numbersOk(g, g.hexes)) continue;
      found++;
      const sc = mode === 'wild' ? 0 : balanceScore(g);
      if (sc < bestScore) { bestScore = sc; best = g.hexes.map(h => [h.terrain, h.token]); }
    }
    if (best) g.hexes.forEach((h, i) => { [h.terrain, h.token] = best[i]; });
    harborTypes = shuffle(spec.harbors.slice(), rnd);
  }
  // harbors spaced around the coast
  const coast = coastalEdgesInOrder(g);
  const harbors = [];
  const N = harborTypes.length;
  const step = coast.length / N;
  const offset = preset ? 0 : Math.floor(rnd() * step);
  const usedV = new Set();
  for (let k = 0; k < N; k++) {
    let idx = Math.floor(offset + k * step) % coast.length;
    // avoid sharing a corner with a previous harbor
    let tries = 0;
    while (coast[idx].v.some(v => usedV.has(v)) && tries++ < 3) idx = (idx + 1) % coast.length;
    const e = coast[idx];
    e.v.forEach(v => usedV.add(v));
    const h = g.hexes[e.hexes[0]];
    const v0 = g.vertices[e.v[0]], v1 = g.vertices[e.v[1]];
    const mx = (v0.x + v1.x) / 2, my = (v0.y + v1.y) / 2;
    const dx = mx - h.x, dy = my - h.y, len = Math.hypot(dx, dy);
    harbors.push({ type: harborTypes[k], edge: e.id, x: h.x + dx / len * 1.55, y: h.y + dy / len * 1.55 });
    for (const v of e.v) g.vertices[v].harbor = harborTypes[k];
  }
  const desert = g.hexes.find(h => h.terrain === 'desert');
  // strip non-serializable/derived references are all ids already
  g.hexes.forEach(h => { h.island = 0; });
  return finish(g, { name, mapType, layout: { type: 'rows', rows: spec.rows }, harbors, banditStart: desert ? desert.id : 0 });
}
function finish(g, extra) {
  return {
    ...extra,
    hexes: g.hexes.map(h => ({ id: h.id, x: h.x, y: h.y, terrain: h.terrain, token: h.token, island: h.island, vertices: h.vertices, neighbors: h.neighbors })),
    vertices: g.vertices.map(v => ({ id: v.id, x: v.x, y: v.y, hexes: v.hexes, adj: v.adj, edges: v.edges, harbor: v.harbor })),
    edges: g.edges.map(e => ({ id: e.id, v: e.v, hexes: e.hexes })),
  };
}

// Compact wire format: geometry is rebuilt on the receiving phone.
export function compactBoard(b) {
  return { name: b.name, mapType: b.mapType, layout: b.layout, t: b.hexes.map(h => h.terrain), k: b.hexes.map(h => h.token), i: b.hexes.map(h => h.island), harbors: b.harbors, banditStart: b.banditStart, raiderStart: b.raiderStart, voyages: b.voyages };
}
export function expandBoard(c) {
  const g = buildGeometry(c.layout);
  g.hexes.forEach((h, i) => { h.terrain = c.t[i]; h.token = c.k[i]; h.island = c.i[i]; });
  for (const hb of c.harbors) for (const v of g.edges[hb.edge].v) g.vertices[v].harbor = hb.type;
  return finish(g, { name: c.name, mapType: c.mapType, layout: c.layout, harbors: c.harbors, banditStart: c.banditStart, raiderStart: c.raiderStart, voyages: c.voyages });
}

// ---------------- Voyages: home island, outer isles, the Mist ----------------
export const VOYAGE_MAPS = {
  standard: { name: 'Voyages', R: 7, C: 9, home: [3, 3], homeExtra: 0, drop: 3, fogCols: 2, isles: 2,
    homeTerrain: { forest: 3, hills: 3, pasture: 3, fields: 3, mountains: 3, desert: 1 },
    isleTerrain: ['gold', 'mountains', 'fields', 'pasture', 'forest', 'hills'],
    fogPool: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'gold', 'fields', 'pasture', 'sea', 'sea'],
    harbors: ['any', 'any', 'any', 'timber', 'clay', 'wool', 'grain', 'ore'], bank: 19,
    dev: { militia: 14, landmark: 5, roadwork: 2, windfall: 2, monopoly: 2 } },
  extended: { name: 'Great Voyages', R: 8, C: 11, home: [3, 3], homeExtra: 4, drop: 1, fogCols: 3, isles: 3,
    homeTerrain: { forest: 4, hills: 4, pasture: 4, fields: 4, mountains: 4, desert: 1 },
    isleTerrain: ['gold', 'mountains', 'fields', 'pasture', 'forest', 'hills', 'gold', 'mountains', 'fields'],
    fogPool: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'gold', 'forest', 'pasture', 'hills', 'mountains', 'fields', 'gold', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea'],
    harbors: ['any', 'any', 'any', 'any', 'timber', 'clay', 'wool', 'wool', 'grain', 'ore'], bank: 24,
    dev: { militia: 20, landmark: 5, roadwork: 3, windfall: 3, monopoly: 3 } },
};
// Fixed Voyages maps (our own designs, tuned with the balance score above).
// . sea  ~ Mist  A gold  F forest  H clay pits  P pasture  G fields  M mountains  D dunes. Odd rows sit half a hex right.
export const VOYAGE_PRESETS = {
  standard: [
    { id: 'sisters', name: 'Three Sisters', grid: ['.........', '.HGG..A..', '.MFHP..M.', '.FPFMP..~', '.HPGD..~~', '..GM...~~', '.....HG.~'],
      tokens: [4, 12, 6, 10, 11, 10, 9, 2, 5, 4, 11, 3, 5, 8, 6, 9, 8, 3, 4, 3, 10] },
    { id: 'scattered', name: 'Scattered Isles', grid: ['......MG.', '.HDM.....', '.FFPH..~~', 'PPMPG..~A', '.GGFG...H', '..MH.....', '.....GH..'],
      tokens: [5, 8, 10, 10, 4, 6, 4, 11, 9, 3, 12, 5, 2, 8, 6, 11, 3, 9, 5, 5, 8, 3, 4] },
    { id: 'mist', name: 'Into the Mist', grid: ['.........', '..GHM..~~', '.HFGP..~~', '.PMDGH.~~', '.MFPP..~~', '..GFF..A.', '......MP.'],
      tokens: [5, 4, 3, 11, 8, 10, 8, 4, 2, 3, 9, 6, 10, 12, 5, 6, 11, 9, 3, 8, 5] },
    { id: 'shores', name: 'Distant Shores', grid: ['..........', '..GMF...HA', '..GFHP...F', '.PFDMG....', '..MHHG..MP', '..PPF...A.', '......GM..', '..........'],
      tokens: [4, 3, 8, 10, 9, 9, 10, 4, 5, 5, 6, 11, 2, 6, 12, 8, 11, 3, 5, 9, 5, 12, 4, 2, 3, 8] },
    { id: 'fourwinds', name: 'Four Winds', starts: 2, grid: ['..........', '.PGP..PMA.', '.HHGH.FMA.', '..FM...GD.', '..........', '.PHF..PGF.', '.GGH.MFFM.', '..M...GP..'],
      tokens: [3, 10, 6, 8, 10, 3, 9, 8, 11, 12, 9, 2, 4, 5, 4, 6, 11, 5, 11, 3, 8, 3, 4, 6, 2, 4, 8, 5, 11, 9, 12, 10] },
    { id: 'mistway', name: 'Mistway', starts: 2, grid: ['.............', '.GGM.~~~.MHF.', '.MHPH.~~.PMHP', 'FGGP.~~~.FGFF', '.MFGF.~~.DMHP', '.GMP.~~~.HPD.', '.............'],
      tokens: [8, 10, 6, 8, 12, 5, 11, 4, 3, 9, 3, 11, 4, 6, 5, 9, 10, 2, 10, 6, 3, 9, 3, 8, 4, 6, 11, 5, 10, 2, 12, 11, 9, 8],
      fogPool: ['gold', 'gold', 'fields', 'pasture', 'forest', 'hills', 'mountains', 'mountains', 'pasture', 'forest', 'sea', 'sea', 'sea'] },
    { id: 'sandbar', name: 'Sandbar Divide', grid: ['...........', '.PH.MG..HG.', '.HPFDFM..A.', 'PGGDHHF....', '.HFMDMP..M.', '.PG.FG..PA.', '...........'],
      tokens: [8, 3, 8, 9, 3, 10, 2, 11, 4, 12, 11, 6, 10, 4, 9, 5, 6, 5, 6, 3, 10, 2, 12, 4, 9, 11, 5, 3, 5, 9] },
  ],
  extended: [
    { id: 'great', name: 'Great Voyages', grid: ['...........', '.FFHF...GM.', '.HPHMG.....', 'MMGFGD..~~A', '.FFPPHH.~~A', '.MGGGP.....', '..PPM...HP.', '...........'],
      tokens: [8, 4, 6, 3, 8, 5, 9, 3, 9, 5, 10, 6, 12, 4, 10, 2, 11, 11, 5, 11, 9, 3, 5, 6, 2, 10, 8, 4, 12, 8, 11, 4, 3, 6] },
    { id: 'far', name: 'Far Reaches', grid: ['......HA...', '.MGFP......', 'HMGPHG..~~.', '.PHDMGF.~~~', 'PMFMPH..~~A', '.MFGFP...HM', '..HGF......', '......FM...'],
      tokens: [11, 6, 6, 4, 5, 3, 4, 10, 11, 9, 12, 8, 3, 8, 2, 5, 9, 10, 2, 10, 10, 9, 6, 5, 6, 5, 4, 3, 11, 9, 4, 3, 11, 8, 8, 12] },
    { id: 'mistway', name: 'Mistway', starts: 2, grid: ['.............', '.GGM.~~~.MHF.', '.MHPH.~~.PMHP', 'FGGP.~~~.FGFF', '.MFGF.~~.DMHP', '.GMP.~~~.HPD.', '.............'],
      tokens: [8, 10, 6, 8, 12, 5, 11, 4, 3, 9, 3, 11, 4, 6, 5, 9, 10, 2, 10, 6, 3, 9, 3, 8, 4, 6, 11, 5, 10, 2, 12, 11, 9, 8],
      fogPool: ['gold', 'gold', 'fields', 'pasture', 'forest', 'hills', 'mountains', 'mountains', 'pasture', 'forest', 'sea', 'sea', 'sea'] },
    { id: 'sandbar', name: 'Sandbar Divide', grid: ['...........', '.PH.MG..HG.', '.HPFDFM..A.', 'PGGDHHF....', '.HFMDMP..M.', '.PG.FG..PA.', '...........'],
      tokens: [8, 3, 8, 9, 3, 10, 2, 11, 4, 12, 11, 6, 10, 4, 9, 5, 6, 5, 6, 3, 10, 2, 12, 4, 9, 11, 5, 3, 5, 9] },
  ],
};
TERRAIN.gold = { name: 'Gold Vein', res: null, gold: true };
TERRAIN.sea = { name: 'Sea', res: null };
TERRAIN.fog = { name: 'Mist', res: null };
export const isLand = isLandT;

function hexDistances(g, from) {
  const d = new Map(from.map(h => [h, 0])); const q = [...from];
  while (q.length) { const h = q.shift(); for (const n of g.hexes[h].neighbors) if (!d.has(n)) { d.set(n, d.get(h) + 1); q.push(n); } }
  return d;
}
function placeTokens(hexes, ids, rnd) {
  const base = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  for (let attempt = 0; attempt < 3000; attempt++) {
    const bag = [];
    while (bag.length < ids.length) bag.push(...shuffle(base.slice(), rnd));
    const toks = bag.slice(0, ids.length);
    ids.forEach((h, i) => { hexes[h].token = toks[i]; });
    if (numbersOk(null, hexes)) return;
  }
}
function presetVoyages(spec, preset, mapType, seed) {
  const R = preset.grid.length, C = preset.grid[0].length;
  const layout = { type: 'grid', R, C };
  const g = buildGeometry(layout);
  const CH = { '.': 'sea', '~': 'fog', A: 'gold', ...LETTER };
  let t = 0;
  g.hexes.forEach(h => { h.terrain = CH[preset.grid[h.row][h.col]]; h.island = -1; h.token = isLandT(h.terrain) && h.terrain !== 'desert' ? preset.tokens[t++] : null; });
  // islands = connected land; the biggest is home (island 0)
  const comps = [];
  for (const h of g.hexes) {
    if (!isLandT(h.terrain) || h.island !== -1) continue;
    const comp = [h.id]; h.island = -2;
    for (let i = 0; i < comp.length; i++) for (const n of g.hexes[comp[i]].neighbors) { const nh = g.hexes[n]; if (isLandT(nh.terrain) && nh.island === -1) { nh.island = -2; comp.push(n); } }
    comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);
  const starts = preset.starts || 1;
  comps.forEach((c, i) => c.forEach(id => { g.hexes[id].island = i < starts ? 0 : i - starts + 1; }));
  g.hexes.forEach(h => { if (h.terrain === 'fog') h.island = 99; });
  const home = comps.slice(0, starts).flat();
  if (preset.fogPool) spec = { ...spec, fogPool: preset.fogPool };
  const fog = g.hexes.filter(h => h.terrain === 'fog').map(h => h.id);
  let hs = 7; for (const ch of preset.id) hs = hs * 31 + ch.charCodeAt(0) >>> 0;
  return voyageFinish(g, spec, { name: preset.name, layout, home, fog, mapType, harborRnd: makeRng(hs), rnd: makeRng(seed) });
}
export function generateVoyages({ mapType = 'standard', seed = 1, presetId }) {
  const spec = VOYAGE_MAPS[mapType];
  const preset = presetId && VOYAGE_PRESETS[mapType].find(p => p.id === presetId);
  if (preset) return presetVoyages(spec, preset, mapType, seed);
  const rnd = makeRng(seed);
  const layout = { type: 'grid', R: spec.R, C: spec.C };
  const g = buildGeometry(layout);
  const at = (r, c) => g.hexes.find(h => h.row === r && h.col === c);
  g.hexes.forEach(h => { h.terrain = 'sea'; h.token = null; h.island = -1; });
  // home island: disk around the home center, ragged edge
  const center = at(...spec.home);
  const dist = hexDistances(g, [center.id]);
  let home = g.hexes.filter(h => dist.get(h.id) <= 2).map(h => h.id);
  const ring3 = shuffle(g.hexes.filter(h => dist.get(h.id) === 3 && h.col < spec.C - spec.fogCols - 1).map(h => h.id), rnd);
  home.push(...ring3.slice(0, spec.homeExtra));
  const edge2 = shuffle(home.filter(h => dist.get(h) === 2), rnd);
  const dropSet = new Set(edge2.slice(0, spec.drop));
  home = home.filter(h => !dropSet.has(h));
  const homeBag = [];
  for (const [k, c] of Object.entries(spec.homeTerrain)) for (let i = 0; i < c; i++) homeBag.push(k);
  while (homeBag.length < home.length) homeBag.push(['forest', 'pasture', 'fields'][homeBag.length % 3]);
  shuffle(homeBag, rnd);
  home.forEach((h, i) => { g.hexes[h].terrain = homeBag[i]; g.hexes[h].island = 0; });
  // the Mist: rightmost columns
  const fog = g.hexes.filter(h => h.col >= spec.C - spec.fogCols && h.row >= 1 && h.row <= spec.R - 2).map(h => h.id);
  fog.forEach(h => { g.hexes[h].terrain = 'fog'; g.hexes[h].island = 99; });
  // outer isles: small clusters two steps from everything
  const homeDist = hexDistances(g, home);
  const fogDist = hexDistances(g, fog);
  const isleTerr = shuffle(spec.isleTerrain.slice(), rnd);
  let isleId = 1;
  const taken = new Set([...home, ...fog]);
  for (let tries = 0; tries < 200 && isleId <= spec.isles; tries++) {
    const cand = g.hexes.filter(h => !taken.has(h.id) && homeDist.get(h.id) >= 2 && fogDist.get(h.id) >= 1 && ![...taken].some(t => g.hexes[t].island > 0 && g.hexes[t].island < 99 && g.hexes[t].neighbors.includes(h.id)));
    if (!cand.length) break;
    const seedHex = cand[Math.floor(rnd() * cand.length)];
    const cluster = [seedHex.id];
    for (const n of shuffle(seedHex.neighbors.slice(), rnd)) {
      if (cluster.length >= 3) break;
      const nh = g.hexes[n];
      if (taken.has(n) || homeDist.get(n) < 2 || fogDist.get(n) < 1) continue;
      if (nh.neighbors.some(x => taken.has(x) && g.hexes[x].island > 0 && g.hexes[x].island < 99)) continue;
      cluster.push(n);
    }
    if (cluster.length < 2) continue;
    for (const h of cluster) { g.hexes[h].terrain = isleTerr.length ? isleTerr.pop() : 'pasture'; g.hexes[h].island = isleId; taken.add(h); }
    isleId++;
  }
  // tokens for visible land (not dunes)
  const land = g.hexes.filter(h => isLandT(h.terrain) && h.terrain !== 'desert').map(h => h.id);
  placeTokens(g.hexes, land, rnd);
  return voyageFinish(g, spec, { name: spec.name, layout, home, fog, mapType, harborRnd: rnd, rnd });
}
function voyageFinish(g, spec, { name, layout, home, fog, mapType, harborRnd, rnd }) {
  // harbors: spread around the home island on good corners, plus one on each outer isle
  const harbors = [];
  const usedV = new Set();
  const landTouch = e => e.v.reduce((n, v) => n + g.vertices[v].hexes.filter(h => isLandT(g.hexes[h].terrain)).length, 0);
  const place = (landSet, types) => {
    const coast = coastByAngle(g, landSet);
    if (!coast.length) return;
    const step = coast.length / types.length;
    const off = Math.floor(harborRnd() * step);
    for (let k = 0; k < types.length; k++) {
      // best corner pair within this stretch of coast
      let best = null, bestQ = -1;
      for (let j = 0; j < Math.max(1, Math.floor(step)); j++) {
        const e = coast[Math.floor(off + k * step + j) % coast.length];
        if (e.v.some(v => usedV.has(v) || g.vertices[v].adj.some(w => usedV.has(w)))) continue;
        const q = landTouch(e);
        if (q > bestQ) { bestQ = q; best = e; }
      }
      if (!best) continue;
      best.v.forEach(v => usedV.add(v));
      const lh = g.hexes[best.hexes.find(h => landSet.has(h))];
      const a = g.vertices[best.v[0]], b = g.vertices[best.v[1]];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = mx - lh.x, dy = my - lh.y, len = Math.hypot(dx, dy);
      harbors.push({ type: types[k], edge: best.id, x: lh.x + dx / len * 1.55, y: lh.y + dy / len * 1.55 });
      for (const v of best.v) g.vertices[v].harbor = types[k];
    }
  };
  place(new Set(home), shuffle(spec.harbors.slice(), harborRnd));
  const isles = [...new Set(g.hexes.filter(h => h.island > 0 && h.island < 99).map(h => h.island))];
  const isleTypes = shuffle(['any', 'timber', 'clay', 'wool', 'grain', 'ore'], harborRnd);
  isles.forEach((id, i) => place(new Set(g.hexes.filter(h => h.island === id).map(h => h.id)), [isleTypes[i % isleTypes.length]]));
  // fog contents are drawn when revealed
  const fogPool = shuffle(spec.fogPool.slice(), rnd).map(t => ({ terrain: t, token: t === 'sea' ? null : [3, 4, 5, 6, 8, 9, 10, 11][Math.floor(rnd() * 8)] }));
  while (fogPool.length < fog.length) fogPool.push({ terrain: 'sea', token: null });
  const homeDist = hexDistances(g, home);
  const desert = home.map(h => g.hexes[h]).find(h => h.terrain === 'desert');
  const seaFar = g.hexes.filter(h => h.terrain === 'sea').sort((a, b) => (homeDist.get(b.id) - homeDist.get(a.id)) || a.id - b.id)[0];
  const board = finish(g, { name, mapType, layout, harbors, banditStart: desert ? desert.id : home[0], raiderStart: seaFar.id, voyages: true });
  return { board, fogPool };
}
