// Hexstead board generation: hex tiles, corner (vertex) and side (edge) graph, harbors.
export const RES = ['timber', 'clay', 'wool', 'grain', 'ore'];
export const RES_INFO = {
  timber: { name: 'Timber', icon: '🪵', color: '#3f7d3a' },
  clay:   { name: 'Clay',   icon: '🧱', color: '#b65a35' },
  wool:   { name: 'Wool',   icon: '🐑', color: '#9cc65b' },
  grain:  { name: 'Grain',  icon: '🌾', color: '#e8bf3c' },
  ore:    { name: 'Ore',    icon: '🪨', color: '#8a8f99' },
};
export const TERRAIN = {
  forest:    { name: 'Forest',    res: 'timber' },
  hills:     { name: 'Clay Pits', res: 'clay' },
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
    { id: 'crossroads', name: 'Crossroads',
      layout: ['FGP', 'HMDG', 'PFGHM', 'GPFM', 'HFP'],
      tokens: [10, 3, 8, 4, 11, 2, 4, 12, 6, 9, 8, 3, 5, 11, 10, 9, 5, 6],
      harbors: ['grain', 'any', 'ore', 'any', 'timber', 'any', 'wool', 'clay', 'any'] },
  ],
  extended: [
    { id: 'starter', name: 'Starter Shores (Great)',
      layout: ['MPF', 'GHPH', 'GFDFM', 'FMGPHP', 'HGPDF', 'GMFM', 'PGH'],
      tokens: [11, 11, 6, 3, 8, 2, 10, 8, 3, 9, 4, 12, 5, 9, 6, 10, 5, 6, 3, 11, 9, 12, 8, 2, 4, 5, 10, 4],
      harbors: ['any', 'wool', 'any', 'ore', 'any', 'grain', 'clay', 'any', 'timber', 'wool', 'any'] },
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
function buildGeometry(rows) {
  const W = Math.sqrt(3);
  const hexes = [];
  const vmap = new Map();
  const vertices = [];
  const edges = [];
  const emap = new Map();
  const n = rows.length;
  rows.forEach((L, i) => {
    for (let j = 0; j < L; j++) {
      const x = (j - (L - 1) / 2) * W;
      const y = (i - (n - 1) / 2) * 1.5;
      hexes.push({ id: hexes.length, row: i, col: j, x, y, terrain: null, token: null, vertices: [], edges: [] });
    }
  });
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

export function generateBoard({ mapType = 'standard', mode = 'random', presetId, seed = 1 }) {
  const spec = MAPS[mapType];
  const rnd = makeRng(seed);
  const g = buildGeometry(spec.rows);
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
  } else {
    const bag = [];
    for (const [k, c] of Object.entries(spec.terrain)) for (let i = 0; i < c; i++) bag.push(k);
    for (let attempt = 0; attempt < 2000; attempt++) {
      shuffle(bag, rnd);
      g.hexes.forEach((h, i) => { h.terrain = bag[i]; });
      const toks = shuffle(spec.tokens.slice(), rnd);
      let t = 0;
      g.hexes.forEach(h => { h.token = h.terrain === 'desert' ? null : toks[t++]; });
      if (numbersOk(g, g.hexes)) break;
    }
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
  return {
    name, mapType,
    hexes: g.hexes.map(h => ({ id: h.id, x: h.x, y: h.y, terrain: h.terrain, token: h.token, vertices: h.vertices, neighbors: h.neighbors })),
    vertices: g.vertices.map(v => ({ id: v.id, x: v.x, y: v.y, hexes: v.hexes, adj: v.adj, edges: v.edges, harbor: v.harbor })),
    edges: g.edges.map(e => ({ id: e.id, v: e.v, hexes: e.hexes })),
    harbors,
    banditStart: desert ? desert.id : 0,
  };
}

// Compact wire format: geometry is rebuilt on the receiving phone.
export function compactBoard(b) {
  return { name: b.name, mapType: b.mapType, t: b.hexes.map(h => h.terrain), k: b.hexes.map(h => h.token), harbors: b.harbors, banditStart: b.banditStart };
}
export function expandBoard(c) {
  const g = buildGeometry(MAPS[c.mapType].rows);
  g.hexes.forEach((h, i) => { h.terrain = c.t[i]; h.token = c.k[i]; });
  for (const hb of c.harbors) for (const v of g.edges[hb.edge].v) g.vertices[v].harbor = hb.type;
  return {
    name: c.name, mapType: c.mapType,
    hexes: g.hexes.map(h => ({ id: h.id, x: h.x, y: h.y, terrain: h.terrain, token: h.token, vertices: h.vertices, neighbors: h.neighbors })),
    vertices: g.vertices.map(v => ({ id: v.id, x: v.x, y: v.y, hexes: v.hexes, adj: v.adj, edges: v.edges, harbor: v.harbor })),
    edges: g.edges.map(e => ({ id: e.id, v: e.v, hexes: e.hexes })),
    harbors: c.harbors, banditStart: c.banditStart,
  };
}
