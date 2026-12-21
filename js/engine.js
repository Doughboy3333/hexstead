// Hexstead rules engine. Pure state + actions; runs on the host (or in node for tests).
import { RES, MAPS, TERRAIN, PIPS, generateBoard, generateVoyages, VOYAGE_MAPS, isLand, makeRng, shuffle } from './board.js';

export const COST = {
  road: { timber: 1, clay: 1 },
  village: { timber: 1, clay: 1, wool: 1, grain: 1 },
  town: { grain: 2, ore: 3 },
  card: { wool: 1, grain: 1, ore: 1 },
  ship: { timber: 1, wool: 1 },
  warden: { wool: 1, ore: 1 },
  promote: { wool: 1, ore: 1 },
  rally: { grain: 1 },
};
// Wardens & Raiders: our own expansion. Halls are paid in one resource, level n costs n of it.
export const HALLS = {
  market:  { name: 'Market Hall',  res: 'wool',   icon: '⚖️', perks: ['', 'Bank trades are 3:1 for everything', 'Wool and grain trade 2:1', 'Market Charter: +2 points if you get here first'] },
  scholar: { name: 'Scholar Hall', res: 'timber', icon: '📜', perks: ['', 'Fortune cards cost no wool', 'Draw a free fortune card', 'Scholar Charter: +2 points if you get here first'] },
  guard:   { name: 'Guard Hall',   res: 'ore',    icon: '🛡️', perks: ['', 'Promoting a warden costs only ore', 'Wardens can reach rank 3', 'Guard Charter: +2 points if you get here first'] },
};
export const RAID_LEN = 7, WARDEN_MAX = 6;
// Wares: towns on pasture, forest or mountains make 1 resource + 1 ware instead of 2 resources. Halls are raised with wares.
export const WARES = { yarn: { name: 'Cloth', icon: '🧵', from: 'pasture', hall: 'market' }, parchment: { name: 'Paper', icon: '📜', from: 'forest', hall: 'scholar' }, steel: { name: 'Coin', icon: '🪙', from: 'mountains', hall: 'guard' } };
export const HALL_WARE = { market: 'yarn', scholar: 'parchment', guard: 'steel' };
// Palisade: a wall around one of your towns. Each raises your hand limit on a 7 by 2.
COST.wall = { clay: 2 };
export const WALL_MAX = 3;
export const handLimit = (state, pid) => 7 + 2 * Object.values(state.buildings).filter(b => b.owner === pid && b.wall).length;
export function legalWalls(state, pid) {
  if (!state.options.wardens) return [];
  if (Object.values(state.buildings).filter(b => b.owner === pid && b.wall).length >= WALL_MAX) return [];
  return Object.entries(state.buildings).filter(([, b]) => b.owner === pid && b.type === 'town' && !b.wall).map(([v]) => +v);
}
// Rivers & Caravans: our own expansion. Bridges cross the river, coins buy goods, caravans spread trade.
export const COST_BRIDGE = { clay: 2, timber: 1 };
COST.caravan = { grain: 1, wool: 1 };
export const CARAVAN_MAX = 12, COIN_PRICE = 2;
// Explorer Fleets (Voyages only): castaways to rescue, treasure in the Mist, the Cartographer award, Swift Sails.
COST.swift = { grain: 1, wool: 1, ore: 1 };
function placeCastaways(board, rnd) {
  const B = board, out = [];
  const cand = B.vertices.filter(v => v.hexes.some(h => B.hexes[h].island > 0 && isLand(B.hexes[h].terrain)) && v.hexes.some(h => B.hexes[h].terrain === 'sea'));
  for (let t = 0; t < 200 && out.length < 3 && cand.length; t++) {
    const v = cand[Math.floor(rnd() * cand.length)];
    const isl = B.hexes[v.hexes.find(h => B.hexes[h].island > 0)].island;
    if (out.some(o => o.isl === isl)) continue;
    out.push({ v: v.id, isl });
  }
  return out.map(o => o.v);
}
function rescueCheck(state, pid, verts) {
  if (!state.options.fleets) return;
  for (const v of verts) {
    const i = state.castaways.indexOf(v);
    if (i < 0) continue;
    state.castaways.splice(i, 1);
    const p = state.players[pid];
    p.rescues = (p.rescues || 0) + 1;
    log(state, `🛟 ${p.name} rescues a stranded crew (+1 point)!`, { kind: 'bonus', pid });
  }
}
// Isle Landmarks (Voyages only): weaver hamlets make cloth, pirate forts can be stormed, a lighthouse wonder.
export const LIGHT_STAGES = [{ clay: 2, ore: 1 }, { timber: 2, ore: 2 }, { grain: 2, wool: 2 }, { ore: 3, clay: 2 }];
COST.storm = { ore: 1, grain: 1 };
function placeLandmarks(board, rnd, taken) {
  const B = board;
  const used = new Set(taken);
  const cand = B.vertices.filter(v => v.hexes.some(h => B.hexes[h].island > 0 && isLand(B.hexes[h].terrain)) && v.hexes.some(h => B.hexes[h].terrain === 'sea'));
  const pickN = (n, avoidIsl) => {
    const out = [];
    for (let t = 0; t < 300 && out.length < n && cand.length; t++) {
      const v = cand[Math.floor(rnd() * cand.length)];
      if (used.has(v.id) || v.adj.some(a => used.has(a))) continue;
      const isl = B.hexes[v.hexes.find(h => B.hexes[h].island > 0)].island;
      if (out.some(o => o.isl === isl) || avoidIsl.has(isl)) continue;
      out.push({ v: v.id, isl }); used.add(v.id);
    }
    return out;
  };
  const tokens = [4, 5, 9, 10]; shuffle(tokens, rnd);
  const hamlets = pickN(2, new Set()).map((o, i) => ({ v: o.v, token: tokens[i] }));
  const forts = pickN(2, new Set()).map(o => ({ v: o.v, hits: 0 }));
  return { hamlets, forts };
}
export function shipTouches(state, pid, v) {
  return state.board.vertices[v].edges.some(e => state.ships[e] === pid);
}
export function stormable(state, pid) {
  if (!state.options.isles) return [];
  return state.forts.filter(f => shipTouches(state, pid, f.v)).map(f => f.v);
}
export const clothVP = p => Math.floor((p.cloth || 0) / 2);
export const sailMoves = (state, pid) => (state.players[pid].swift ? 2 : 1);
export const edgeCost = (state, e) => (state.rivers && state.rivers.includes(+e)) ? COST_BRIDGE : COST.road;
function makeRiver(board, rnd) {
  const land = h => isLand(board.hexes[h].terrain) && board.hexes[h].terrain !== 'desert';
  const inner = e => board.edges[e].hexes.length === 2 && board.edges[e].hexes.every(land);
  const coastV = board.vertices.filter(v => v.hexes.filter(h => isLand(board.hexes[h].terrain)).length <= 2 && v.edges.some(inner));
  let best = [];
  for (let t = 0; t < 80 && best.length < 6; t++) {
    let v = coastV[Math.floor(rnd() * coastV.length)];
    if (!v) break;
    const seen = new Set([v.id]), path = [];
    while (path.length < 7) {
      const opts = v.edges.filter(e => inner(e) && !path.includes(e)).map(e => [e, board.edges[e].v[0] === v.id ? board.edges[e].v[1] : board.edges[e].v[0]]).filter(([, n]) => !seen.has(n));
      if (!opts.length) break;
      const [e, n] = opts[Math.floor(rnd() * opts.length)];
      path.push(e); seen.add(n); v = board.vertices[n];
    }
    if (path.length > best.length) best = path;
  }
  return best;
}
function caravanStart(board) {
  const d = board.hexes.find(h => h.terrain === 'desert') || board.hexes.find(h => isLand(h.terrain));
  return d.id;
}
export function caravanTargets(state) {
  if (!state.options.caravans) return [];
  const B = state.board, cam = state.camels;
  if (cam.length >= CARAVAN_MAX) return [];
  let ends;
  if (!cam.length) ends = new Set(B.hexes[state.oasis].vertices);
  else {
    const deg = {};
    for (const e of cam) for (const v of B.edges[e].v) deg[v] = (deg[v] || 0) + 1;
    ends = new Set(Object.keys(deg).filter(v => deg[v] === 1).map(Number));
  }
  const onLine = new Set(cam.flatMap(e => B.edges[e].v));
  const out = [];
  for (const v of ends) for (const e of B.vertices[v].edges) {
    if (cam.includes(e)) continue;
    const ed = B.edges[e];
    if (!ed.hexes.some(h => isLand(B.hexes[h].terrain))) continue;
    const other = ed.v[0] === v ? ed.v[1] : ed.v[0];
    if (cam.length && onLine.has(other)) continue;
    out.push(e);
  }
  return [...new Set(out)];
}
function coin(state, p, n, why) { p.coins += n; if (why) log(state, `${p.name} earns ${n} coin${n > 1 ? 's' : ''} ${why}.`, { kind: 'coin', pid: p.id, quiet: true }); updatePurse(state); }
function updatePurse(state) {
  if (!state.options.caravans) return;
  const max = Math.max(...state.players.map(p => p.coins));
  const top = state.players.filter(p => p.coins === max);
  const h = state.purse;
  if (h !== null && state.players[h].coins === max) return;
  const prev = h;
  state.purse = max >= 4 && top.length === 1 ? top[0].id : (h !== null && state.players[h].coins >= max ? h : null);
  if (state.purse !== prev && state.purse !== null) log(state, `${state.players[state.purse].name} holds the Golden Purse (+1 point).`, { kind: 'bonus' });
}
function updateCaravanMaster(state) {
  const cnt = state.players.map(p => state.camelBy.filter(x => x === p.id).length);
  const max = Math.max(...cnt);
  const h = state.caravanMaster;
  if (h !== null && cnt[h] === max) return;
  const top = state.players.filter(p => cnt[p.id] === max);
  const prev = h;
  state.caravanMaster = max >= 3 && top.length === 1 ? top[0].id : h;
  if (state.caravanMaster !== prev && state.caravanMaster !== null) log(state, `${state.players[state.caravanMaster].name} becomes Caravan Master (+1 point).`, { kind: 'bonus' });
}
export function costOf(state, pid, what) {
  const p = state.players[pid], h = p.halls;
  if (isTK(state)) {
    if (what === 'town' && p.herbal === state.turn) return { grain: 1, ore: 2 };
    if (what === 'promote' && p.freePromote) return {};
    if (what === 'warden' && p.freeKnight) return {};
    if (what === 'wall' && p.freeWall) return {};
    return COST[what];
  }
  if (h && what === 'card' && h.scholar >= 2) return { grain: 1, ore: 1 };
  if (h && what === 'promote' && h.guard >= 2) return { ore: 1 };
  return COST[what];
}
export const PIECES = { road: 15, village: 5, town: 4, ship: 15 };
export const DEV_INFO = {
  militia:  { name: 'Militia',           desc: 'Move the bandit and take a card from a neighbor. Counts toward Largest Militia.' },
  landmark: { name: 'Landmark',          desc: 'Worth 1 victory point. Kept hidden until the game ends.' },
  roadwork: { name: 'Roadwork',          desc: 'Build 2 roads for free.' },
  windfall: { name: 'Windfall',          desc: 'Take any 2 resources from the bank.' },
  monopoly: { name: 'Market Corner',     desc: 'Name a resource. Every other player gives you all of theirs.' },
};
export const COLORS = [
  { id: 'red', hex: '#c8352b', name: 'Red' },
  { id: 'blue', hex: '#2f5fb3', name: 'Blue' },
  { id: 'orange', hex: '#e27a1f', name: 'Orange' },
  { id: 'white', hex: '#f1ede2', name: 'White' },
  { id: 'green', hex: '#3d8b3d', name: 'Green' },
  { id: 'brown', hex: '#7a4b2a', name: 'Brown' },
];

const emptyRes = () => ({ timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 });
export const sumRes = r => RES.reduce((s, k) => s + (r[k] || 0), 0);
const hasRes = (have, cost) => RES.every(k => (have[k] || 0) >= (cost[k] || 0));
const payRes = (state, p, cost) => { for (const k of RES) { const n = cost[k] || 0; p.res[k] -= n; state.bank[k] += n; } };

function rand(state) {
  let s = state.rng = (state.rng + 0x6D2B79F5) | 0;
  let t = Math.imul(s ^ (s >>> 15), s | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createGame(opts) {
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const n = opts.players.length;
  const mapType = n >= 5 ? 'extended' : (opts.mapType || 'standard');
  const voyages = opts.mode === 'voyages';
  let board, fogPool = [];
  if (voyages) ({ board, fogPool } = generateVoyages({ mapType, seed, presetId: opts.mapMode === 'preset' ? opts.presetId : null }));
  else board = generateBoard({ mapType, mode: opts.mapMode || 'random', presetId: opts.presetId, seed });
  const spec = voyages ? VOYAGE_MAPS[mapType] : MAPS[mapType];
  if (opts.fleets && voyages && fogPool.length) {
    const r0 = makeRng(seed ^ 0x2f1);
    const idx = fogPool.map((_, i) => i); shuffle(idx, r0);
    for (const i of idx.slice(0, Math.min(3, Math.ceil(fogPool.length / 3)))) fogPool[i] = { ...fogPool[i], treasure: true };
  }
  const rnd = makeRng(seed ^ 0x5bd1e995);
  const deck = [];
  for (const [k, c] of Object.entries(spec.dev)) for (let i = 0; i < c; i++) deck.push(k);
  shuffle(deck, rnd);
  const players = opts.players.map((p, i) => ({
    id: i, name: p.name, color: p.color, kind: p.kind || 'human', difficulty: p.difficulty || 'medium',
    clientId: p.clientId || null,
    res: emptyRes(), dev: [], knights: 0, roadsLeft: PIECES.road, villagesLeft: PIECES.village, townsLeft: PIECES.town,
    shipsLeft: voyages ? PIECES.ship : 0, charters: [], longest: 0,
    ...(opts.caravans ? { coins: 0 } : {}),
    ...(opts.fleets && voyages ? { rescues: 0, lifted: 0, swift: false } : {}),
    ...(opts.isles && voyages ? { cloth: 0, light: 0, fortsTaken: 0 } : {}),
    ...(opts.wardens ? { halls: { market: 0, scholar: 0, guard: 0 }, shields: 0, wardensLeft: WARDEN_MAX, wares: { yarn: 0, parchment: 0, steel: 0 }, prog: [], vpCards: 0 } : {}),
  }));
  const bank = {}; for (const k of RES) bank[k] = spec.bank;
  // random seating order for who goes first
  const first = opts.randomFirst === false ? 0 : Math.floor(rnd() * n);
  const order = [];
  for (let i = 0; i < n; i++) order.push((first + i) % n);
  const state = {
    v: 1, seed, rng: seed ^ 0x9e3779b9,
    options: {
      vpToWin: opts.vpToWin || ((voyages ? 14 : 10) + (opts.wardens ? 3 : 0) + (opts.caravans ? 1 : 0) + (opts.fleets && voyages ? 2 : 0) + (opts.isles && voyages ? 2 : 0)), voyages, wardens: !!opts.wardens, caravans: !!opts.caravans, fleets: !!(opts.fleets && voyages), isles: !!(opts.isles && voyages),
      friendlyBandit: !!opts.friendlyBandit,
      extraBuild: opts.extraBuild ?? (n >= 5),
    },
    board, players, bank, deck,
    buildings: {}, roads: {}, ships: {},
    rivers: opts.caravans ? makeRiver(board, rnd) : [], camels: [], camelBy: [], oasis: opts.caravans ? caravanStart(board) : null, purse: null, caravanMaster: null, coinBuys: 0,
    castaways: opts.fleets && voyages ? placeCastaways(board, rnd) : [], cartographer: null,
    hamlets: [], forts: [], lightFirst: null, stormed: false,
    wardens: {}, raid: opts.wardens ? { pos: 0, last: null, count: 0 } : null, hallCharter: { market: null, scholar: null, guard: null },
    prog: opts.wardens ? makeProgDecks(makeRng(seed ^ 0x7c3)) : null, metro: { market: null, guard: null, scholar: null }, merchant: null, fleet: null, diviner: null, pick: null, banditMode: null, event: null,
    bandit: board.banditStart, raider: voyages ? board.raiderStart : null, fogPool, boardVer: 0, goldPick: null,
    phase: 'setup',
    setup: { order: [...order, ...order.slice().reverse()], idx: 0, step: 'village', lastVertex: null },
    current: order[0], turnOrder: order, turn: 0,
    dice: null, rolled: false, devPlayed: false,
    discard: null, returnPhase: null, roadBuilding: 0, extra: null,
    offer: null, offerSeq: 0,
    longestRoad: null, largestArmy: null,
    winner: null, log: [], rollHist: {}, seq: 0, botTurn: {},
  };
  if (state.options.isles) Object.assign(state, placeLandmarks(board, makeRng(seed ^ 0x51e), state.castaways));
  log(state, `New game on ${board.name}. ${players[order[0]].name} places first.`);
  return state;
}

export function log(state, text, extra) {
  state.log.push({ i: state.seq, t: text, ...(extra || {}) });
  if (state.log.length > 80) state.log.splice(0, state.log.length - 80);
}

// ---------- queries ----------
export const P = (state, id) => state.players[id];
export function harborRatios(state, pid) {
  const r = { timber: 4, clay: 4, wool: 4, grain: 4, ore: 4 };
  for (const [v, b] of Object.entries(state.buildings)) {
    if (b.owner !== pid) continue;
    const h = state.board.vertices[v].harbor;
    if (h === 'any') for (const k of RES) r[k] = Math.min(r[k], 3);
    else if (h) r[h] = 2;
  }
  if (isTK(state)) {
    if (state.merchant && state.merchant.pid === pid) { const k = TERRAIN[state.board.hexes[state.merchant.hex].terrain].res; if (k) r[k] = 2; }
    if (state.fleet && state.fleet.pid === pid && state.fleet.turn === state.turn && RES.includes(state.fleet.k)) r[state.fleet.k] = 2;
    return r;
  }
  const hl = state.players[pid].halls;
  if (hl && hl.market >= 2) for (const k of RES) r[k] = Math.min(r[k], 3);
  if (hl && hl.market >= 3) { r.wool = 2; r.grain = 2; }
  return r;
}

export function bankRatio(state, pid, k) {
  if (RES.includes(k)) return harborRatios(state, pid)[k];
  const p = state.players[pid];
  if ((p.halls && p.halls.market >= 3) || (state.fleet && state.fleet.pid === pid && state.fleet.turn === state.turn && state.fleet.k === k)) return 2;
  return 4;
}
export const landHex = (state, h) => isLand(state.board.hexes[h].terrain);
const seaHex = (state, h) => state.board.hexes[h].terrain === 'sea';
export function vertexFree(state, v) {
  if (state.buildings[v] || (state.wardens && state.wardens[v])) return false;
  if (state.forts && state.forts.some(f => f.v === v)) return false;
  return state.board.vertices[v].adj.every(a => !state.buildings[a]);
}
function touchesOwnRoad(state, pid, v) {
  return state.board.vertices[v].edges.some(e => state.roads[e] === pid || (state.ships && state.ships[e] === pid));
}
export function canVillage(state, pid, v, setup) {
  if (!state.board.vertices[v] || !vertexFree(state, v)) return false;
  const hs = state.board.vertices[v].hexes;
  if (!hs.some(h => landHex(state, h))) return false;
  if (setup && state.options.voyages && !hs.some(h => state.board.hexes[h].island === 0)) return false;
  // a starting building needs somewhere to put its road or ship
  if (setup && !state.board.vertices[v].edges.some(e => !edgeUsed(state, e) && (state.board.edges[e].hexes.some(h => landHex(state, h)) || (state.options.voyages && state.board.edges[e].hexes.some(h => seaHex(state, h)) && !state.board.edges[e].hexes.includes(state.raider))))) return false;
  return setup || touchesOwnRoad(state, pid, v);
}
const edgeUsed = (state, e) => state.roads[e] !== undefined || (state.ships && state.ships[e] !== undefined);
export function canShip(state, pid, e) {
  const ed = state.board.edges[e];
  if (!ed || !state.options.voyages || edgeUsed(state, e)) return false;
  if (!ed.hexes.some(h => seaHex(state, h))) return false;
  if (ed.hexes.includes(state.raider)) return false;
  return ed.v.some(v => {
    const b = state.buildings[v];
    if (b) return b.owner === pid;
    return state.board.vertices[v].edges.some(x => x !== e && state.ships[x] === pid);
  });
}
// Set sail: once per turn you may move one ship at the loose end of a line (not one launched this turn).
export function movableShips(state, pid) {
  if (!state.options.voyages || (state.shipMoved || 0) >= sailMoves(state, pid)) return [];
  const B = state.board, built = state.shipBuilt || {};
  return Object.keys(state.ships).map(Number).filter(e => {
    if (state.ships[e] !== pid || built[e] === state.turn) return false;
    if (B.edges[e].hexes.includes(state.raider)) return false;
    return B.edges[e].v.some(v => {
      const b = state.buildings[v];
      if (b && b.owner === pid) return false;
      return !B.vertices[v].edges.some(x => x !== e && (state.ships[x] === pid || state.roads[x] === pid));
    });
  });
}
export function shipMoveTargets(state, pid, from) {
  if (state.ships[from] !== pid) return [];
  delete state.ships[from];
  const t = legalShips(state, pid).filter(e => e !== from);
  state.ships[from] = pid;
  return t;
}
export function legalShips(state, pid) {
  if (!state.options.voyages) return [];
  return state.board.edges.map(e => e.id).filter(e => canShip(state, pid, e));
}
export function canRoad(state, pid, e, fromVertex) {
  const ed = state.board.edges[e];
  if (!ed || edgeUsed(state, e)) return false;
  if (!ed.hexes.some(h => landHex(state, h))) return false;
  if (fromVertex !== undefined && fromVertex !== null) return ed.v.includes(fromVertex);
  return ed.v.some(v => {
    const b = state.buildings[v];
    if (b && b.owner === pid) return true;
    if (b && b.owner !== pid) return false;
    const w = state.wardens && state.wardens[v];
    if (w && w.owner !== pid) return false;
    return state.board.vertices[v].edges.some(x => x !== e && state.roads[x] === pid);
  });
}
export function legalVillages(state, pid, setup) {
  return state.board.vertices.map(v => v.id).filter(v => canVillage(state, pid, v, setup));
}
export function legalRoads(state, pid, fromVertex) {
  return state.board.edges.map(e => e.id).filter(e => canRoad(state, pid, e, fromVertex));
}
export function legalTowns(state, pid) {
  return Object.entries(state.buildings).filter(([, b]) => b.owner === pid && b.type === 'village').map(([v]) => +v);
}

// ---------- Wardens & Raiders queries ----------
export function legalWardenSpots(state, pid) {
  if (!state.options.wardens) return [];
  return state.board.vertices.map(v => v.id).filter(v => !state.buildings[v] && !state.wardens[v]
    && state.board.vertices[v].hexes.some(h => landHex(state, h))
    && state.board.vertices[v].edges.some(e => state.roads[e] === pid));
}
export const wardenMaxRank = (state, pid) => (state.players[pid].halls && state.players[pid].halls.guard >= 3) ? 3 : 2;
export function myWardens(state, pid) {
  return Object.entries(state.wardens || {}).filter(([, w]) => w.owner === pid).map(([v, w]) => ({ v: +v, ...w }));
}
export function defenseOf(state, pid) {
  return myWardens(state, pid).reduce((s, w) => s + (w.active ? w.rank : 0), 0);
}
export function raidStrength(state) {
  return Object.values(state.buildings).filter(b => b.type === 'town').length;
}
export function chaseTargets(state, pid) {
  return myWardens(state, pid).filter(w => w.active && w.used !== state.turn && w.actTurn !== state.turn && state.board.vertices[w.v].hexes.includes(state.bandit)).map(w => w.v);
}
function advanceRaid(state) {
  const r = state.raid;
  r.pos++;
  if (r.pos < RAID_LEN) { log(state, `The raider ship sails closer (${r.pos}/${RAID_LEN}).`, { kind: 'raid' }); return; }
  r.pos = 0;
  if (isTK(state)) return tkAttack(state);
  const str = raidStrength(state);
  const def = state.players.map(q => defenseOf(state, q.id));
  const total = def.reduce((a, b) => a + b, 0);
  let msg;
  if (str === 0) msg = 'Raiders land, but find no towns worth taking and sail off.';
  else if (total >= str) {
    const best = Math.max(...def);
    const top = state.players.filter(q => def[q.id] === best && best > 0);
    if (top.length === 1) { top[0].shields++; msg = `Raiders (${str}) are driven off by wardens (${total})! ${top[0].name} earns the Realm Shield (+1 point).`; }
    else {
      const got = [];
      for (const q of top) if (state.deck.length) { q.dev.push({ type: state.deck.pop(), turn: state.turn }); got.push(q.name); }
      msg = `Raiders (${str}) are driven off by wardens (${total})! ${got.length ? got.join(' and ') + ' each draw a fortune card.' : ''}`;
    }
  } else {
    const owners = state.players.filter(q => Object.values(state.buildings).some(b => b.owner === q.id && b.type === 'town'));
    const low = Math.min(...owners.map(q => def[q.id]));
    const hit = owners.filter(q => def[q.id] === low);
    const parts = [];
    for (const q of hit) {
      const n = Math.max(sumRes(q.res) ? 1 : 0, Math.floor(sumRes(q.res) / 2));
      for (let i = 0; i < n; i++) {
        const pool = RES.filter(k => q.res[k] > 0);
        const k = pool[Math.floor(rand(state) * pool.length)];
        q.res[k]--; state.bank[k]++;
      }
      let hall = '';
      const hk = Object.keys(q.halls).filter(k => q.halls[k] > 0).sort((a, b) => q.halls[b] - q.halls[a])[0];
      if (hk) { q.halls[hk]--; hall = `, ${HALLS[hk].name} drops a level`; }
      parts.push(`${q.name} loses ${n} card${n === 1 ? '' : 's'}${hall}`);
    }
    msg = `Raiders (${str}) overrun the wardens (${total})! ${parts.join('; ')}.`;
  }
  for (const w of Object.values(state.wardens)) w.active = false;
  state.raid.last = { turn: state.turn, str, total, won: str === 0 || total >= str };
  state.raid.count = (state.raid.count || 0) + 1; if (!state.raid.last.won) state.raid.lost = (state.raid.lost || 0) + 1;
  log(state, '🏴 ' + msg, { kind: 'raidland' });
}

export function visibleVP(state, pid) {
  let vp = 0;
  for (const b of Object.values(state.buildings)) if (b.owner === pid) vp += b.type === 'town' ? 2 : 1;
  vp += 2 * (state.players[pid].charters || []).length;
  vp += state.players[pid].shields || 0;
  if (state.purse === pid) vp += 1;
  if (state.caravanMaster === pid) vp += 1;
  vp += state.players[pid].rescues || 0;
  if (state.cartographer === pid) vp += 2;
  const pp = state.players[pid];
  if (state.options && state.options.isles) { vp += clothVP(pp); if (pp.light >= 4) vp += 2; if (state.lightFirst === pid) vp += 1; }
  if (state.hallCharter) for (const k in state.hallCharter) if (state.hallCharter[k] === pid) vp += 2;
  if (state.metro) for (const k in state.metro) if (state.metro[k] && state.metro[k].pid === pid) vp += 2;
  if (state.merchant && state.merchant.pid === pid) vp += 1;
  vp += pp.vpCards || 0;
  if (state.longestRoad === pid) vp += 2;
  if (state.largestArmy === pid) vp += 2;
  return vp;
}
export function totalVP(state, pid) {
  const p = state.players[pid];
  return visibleVP(state, pid) + (p.dev ? p.dev.filter(d => d.type === 'landmark').length : 0);
}

export function longestRoadOf(state, pid) {
  const B = state.board;
  const ships = state.ships || {};
  const kind = e => state.roads[e] === pid ? 'r' : ships[e] === pid ? 's' : null;
  const mine = B.edges.map(e => e.id).filter(e => kind(e));
  if (!mine.length) return 0;
  let best = 0;
  const blocked = v => (state.buildings[v] && state.buildings[v].owner !== pid) || (state.wardens && state.wardens[v] && state.wardens[v].owner !== pid);
  const own = v => state.buildings[v] && state.buildings[v].owner === pid;
  const used = new Set();
  const dfs = (v, len, last) => {
    if (len > best) best = len;
    if (len > 0 && blocked(v)) return;
    for (const e of B.vertices[v].edges) {
      const k = kind(e);
      if (!k || used.has(e)) continue;
      if (last && k !== last && !own(v)) continue; // road and ship only join at your own building
      used.add(e);
      const ed = B.edges[e];
      dfs(ed.v[0] === v ? ed.v[1] : ed.v[0], len + 1, k);
      used.delete(e);
    }
  };
  const starts = new Set();
  for (const e of mine) for (const v of B.edges[e].v) starts.add(v);
  for (const v of starts) dfs(v, 0, null);
  return best;
}

function updateLongestRoad(state) {
  let max = 0;
  for (const p of state.players) { p.longest = longestRoadOf(state, p.id); max = Math.max(max, p.longest); }
  const holder = state.longestRoad;
  if (holder !== null && state.players[holder].longest === max && max >= 5) return;
  const top = state.players.filter(p => p.longest === max);
  const prev = holder;
  if (max >= 5 && top.length === 1) state.longestRoad = top[0].id;
  else if (holder !== null && (state.players[holder].longest < max || max < 5)) state.longestRoad = null;
  if (state.longestRoad !== prev && state.longestRoad !== null) log(state, `${state.players[state.longestRoad].name} takes Longest Highway (${max}).`, { kind: 'bonus' });
  else if (state.longestRoad === null && prev !== null) log(state, `Longest Highway is up for grabs again.`, { kind: 'bonus' });
}
function updateLargestArmy(state, pid) {
  const p = state.players[pid];
  if (p.knights < 3) return;
  const holder = state.largestArmy;
  if (holder === pid) return;
  if (holder === null || p.knights > state.players[holder].knights) {
    state.largestArmy = pid;
    log(state, `${p.name} takes Largest Militia (${p.knights}).`, { kind: 'bonus' });
  }
}

function checkWin(state) {
  if (state.phase === 'setup' || state.winner !== null) return;
  const pid = state.current;
  if (totalVP(state, pid) >= state.options.vpToWin) {
    state.winner = pid;
    state.phase = 'over';
    log(state, `🏆 ${state.players[pid].name} wins with ${totalVP(state, pid)} points!`, { kind: 'win' });
  }
}

// Who is expected to act right now (for UI + bots).
export function pendingActors(state) {
  if (state.phase === 'over') return [];
  if (state.phase === 'discard') return Object.keys(state.discard).map(Number);
  if (state.phase === 'gold') return Object.keys(state.goldPick).map(Number);
  if (state.phase === 'extra') return [state.extra.queue[0]];
  if (state.phase === 'pick') return [state.pick.pid];
  return [state.current];
}

export function stealTargets(state, pid, hex) {
  const set = new Set();
  const cnt = o => state.players[o].res ? handSize(state, state.players[o]) : state.players[o].resCount;
  if (seaHex(state, hex)) {
    for (const [e, o] of Object.entries(state.ships || {})) if (o !== pid && state.board.edges[e].hexes.includes(hex) && cnt(o) > 0) set.add(o);
    return [...set];
  }
  for (const v of state.board.hexes[hex].vertices) {
    const b = state.buildings[v];
    if (b && b.owner !== pid && cnt(b.owner) > 0) set.add(b.owner);
  }
  return [...set];
}
export function banditAllowed(state, pid, hex) {
  const t = state.board.hexes[hex].terrain;
  if (t === 'fog') return false;
  if (t === 'sea') {
    if (!state.options.voyages || hex === state.raider) return false;
    if (!state.options.friendlyBandit) return true;
    for (const [e, o] of Object.entries(state.ships || {})) if (o !== pid && state.board.edges[e].hexes.includes(hex) && visibleVP(state, o) <= 2) return false;
    return true;
  }
  if (hex === state.bandit) return false;
  if (!state.options.friendlyBandit) return true;
  // friendly: can't block a hex touching a player with <=2 visible points (unless it's only you)
  for (const v of state.board.hexes[hex].vertices) {
    const b = state.buildings[v];
    if (b && b.owner !== pid && visibleVP(state, b.owner) <= 2) return false;
  }
  return true;
}

// ---------- Towns & Knights (opts.wardens): our store-brand take on the classic knights expansion ----------
// Three improvement tracks, each paid in its own commodity. Level n costs n commodities.
export const TK = {
  market:  { name: 'Trade',    color: '#d9a520', ware: 'yarn',      levels: ['Stall', 'Market', 'Guild', 'Counting House', 'Grand Bazaar'], ability: 'Guild', abilityDesc: 'Trade commodities 2:1 with the bank.' },
  guard:   { name: 'Politics', color: '#2f6fc9', ware: 'steel',     levels: ['Moot Hall', 'Chapel', 'Keep', 'Minster', 'High Council'], ability: 'Keep', abilityDesc: 'Promote strong knights to mighty knights.' },
  scholar: { name: 'Science',  color: '#3d9b48', ware: 'parchment', levels: ['Cloister', 'Archive', 'Waterworks', 'Playhouse', 'Academy'], ability: 'Waterworks', abilityDesc: 'When a roll other than 7 gives you nothing, take 1 resource of your choice.' },
};
export const KNIGHT_NAMES = ['', 'Basic Knight', 'Strong Knight', 'Mighty Knight'];
export const EVENT_FACES = ['ship', 'ship', 'ship', 'market', 'guard', 'scholar'];
// Progress cards: 3 decks of 18.
export const PROG = {
  tharbor:  { track: 'market', n: 2, name: 'Trade Harbor', desc: 'Each opponent with a commodity swaps 1 of them for 1 resource from your hand.' },
  mtrader:  { track: 'market', n: 2, name: 'Master Trader', need: 'richer', desc: 'Pick a player with more points than you. Take 2 cards from their hand.' },
  trader:   { track: 'market', n: 6, name: 'Trader', need: 'merchant', desc: 'Put the Trader on a tile next to your village or town. You trade that tile\'s resource 2:1, and the Trader is worth 1 point while you hold him.' },
  tfleet:   { track: 'market', n: 2, name: 'Trader Fleet', need: 'any', desc: 'For the rest of this turn, trade one resource or commodity of your choice 2:1 with the bank.' },
  rcorner:  { track: 'market', n: 4, name: 'Resource Corner', need: 'res', desc: 'Name a resource. Each opponent gives you 2 of it (or what they have).' },
  gcorner:  { track: 'market', n: 2, name: 'Goods Corner', need: 'ware', desc: 'Name a commodity. Each opponent gives you 1 of it.' },
  abbot:    { track: 'guard', n: 2, name: 'Abbot', need: 'bandit', desc: 'Move the bandit, then take 1 random card from every player next to its new tile.' },
  charter:  { track: 'guard', n: 1, name: 'Royal Charter', vp: true, desc: 'Worth 1 point. Revealed as soon as you draw it.' },
  turncoat: { track: 'guard', n: 2, name: 'Turncoat', need: 'kplayer', desc: 'An opponent removes one of their knights. You place a knight of the same strength for free.' },
  envoy:    { track: 'guard', n: 2, name: 'Envoy', need: 'edge', desc: 'Remove an open road (one end touches nothing). If it was yours, place it again for free.' },
  scheme:   { track: 'guard', n: 2, name: 'Scheme', need: 'knight', desc: 'Displace an opponent\'s knight that touches one of your roads.' },
  wrecker:  { track: 'guard', n: 2, name: 'Wrecker', desc: 'Each player with as many points as you or more discards half their cards.' },
  snoop:    { track: 'guard', n: 3, name: 'Snoop', need: 'cplayer', desc: 'Look at an opponent\'s progress cards and take one.' },
  warchief: { track: 'guard', n: 2, name: 'War Chief', desc: 'Activate all of your knights for free.' },
  feast:    { track: 'guard', n: 2, name: 'Feast', desc: 'Each player with more points than you gives you 2 cards.' },
  diviner:  { track: 'scholar', n: 2, name: 'Diviner', need: 'dice', preRoll: true, desc: 'Play before you roll. You choose what the white and red dice show.' },
  hoist:    { track: 'scholar', n: 2, name: 'Hoist', desc: 'Your next city improvement this turn costs 1 commodity less.' },
  mason:    { track: 'scholar', n: 1, name: 'Mason', desc: 'Build a town wall for free.' },
  tinkerer: { track: 'scholar', n: 2, name: 'Tinkerer', need: 'hex2', desc: 'Swap two number tokens. 2, 6, 8 and 12 can\'t be moved.' },
  watermill:{ track: 'scholar', n: 2, name: 'Watermill', desc: 'Take 2 grain for each fields tile next to your villages and towns.' },
  herbalist:{ track: 'scholar', n: 2, name: 'Herbalist', desc: 'This turn you may upgrade one village to a town for 2 ore and 1 grain.' },
  quarry:   { track: 'scholar', n: 2, name: 'Quarry', desc: 'Take 2 ore for each mountains tile next to your villages and towns.' },
  press:    { track: 'scholar', n: 1, name: 'Printing Press', vp: true, desc: 'Worth 1 point. Revealed as soon as you draw it.' },
  roadcrew: { track: 'scholar', n: 2, name: 'Road Crew', desc: 'Build 2 roads (or ships) for free.' },
  smith:    { track: 'scholar', n: 2, name: 'Blacksmith', desc: 'Promote up to 2 of your knights for free.' },
};
export const PROG_LIMIT = 4;
const WK = ['yarn', 'parchment', 'steel'];
export const isTK = state => !!(state.options && state.options.wardens);
export const handSize = (state, p) => sumRes(p.res) + (isTK(state) && p.wares ? WK.reduce((s, k) => s + (p.wares[k] || 0), 0) : 0);
export const tradeKeys = state => isTK(state) ? [...RES, ...WK] : RES;
export const sumAll = (state, r) => tradeKeys(state).reduce((a, k) => a + ((r && r[k]) || 0), 0);
export const hasAll = (state, p, r) => tradeKeys(state).every(k => (RES.includes(k) ? p.res[k] : ((p.wares && p.wares[k]) || 0)) >= ((r && r[k]) || 0));
const cleanAll = (state, r) => { const o = {}; if (r) for (const k of tradeKeys(state)) if (r[k] > 0) o[k] = r[k] | 0; return o; };
export const fmtAll = (state, r) => tradeKeys(state).filter(k => r[k]).map(k => `${r[k]} ${RES.includes(k) ? k : WARES[k].name.toLowerCase()}`).join(' + ') || 'nothing';
export const robberLocked = state => isTK(state) && !(state.raid && state.raid.count);
function makeProgDecks(rnd) {
  const d = { market: [], guard: [], scholar: [] };
  for (const [k, c] of Object.entries(PROG)) for (let i = 0; i < c.n; i++) d[c.track].push(k);
  for (const t in d) shuffle(d[t], rnd);
  return d;
}
export const knightCount = (state, pid, rank) => Object.values(state.wardens || {}).filter(w => w.owner === pid && w.rank === rank).length;
export const canKnightAct = (state, w) => w.active && w.actTurn !== state.turn;
// Corners a knight can walk to along its owner's roads (empty corners, or a weaker rival knight to push out).
export function knightMoveTargets(state, pid, from) {
  const w = state.wardens[from]; if (!w || w.owner !== pid) return [];
  const B = state.board, seen = new Set([from]), out = [], q = [from];
  while (q.length) {
    const v = q.shift();
    for (const e of B.vertices[v].edges) {
      if (state.roads[e] !== pid) continue;
      const ed = B.edges[e], o = ed.v[0] === v ? ed.v[1] : ed.v[0];
      if (seen.has(o)) continue; seen.add(o);
      const b = state.buildings[o], k = state.wardens[o];
      if (!b && !k) { out.push(o); q.push(o); }
      else if (k && k.owner !== pid && k.rank < w.rank) out.push(o);
      else if (b && b.owner === pid) q.push(o);
    }
  }
  return out;
}
function displaceKnight(state, at) {
  const k = state.wardens[at]; if (!k) return;
  delete state.wardens[at];
  const B = state.board, seen = new Set([at]), q = [at];
  let dest = null;
  while (q.length && dest === null) {
    const v = q.shift();
    for (const e of B.vertices[v].edges) {
      if (state.roads[e] !== k.owner) continue;
      const ed = B.edges[e], o = ed.v[0] === v ? ed.v[1] : ed.v[0];
      if (seen.has(o)) continue; seen.add(o);
      const b = state.buildings[o];
      if (!b && !state.wardens[o]) { dest = o; break; }
      if (b && b.owner === k.owner) q.push(o);
    }
  }
  const q2 = state.players[k.owner];
  if (dest !== null) { state.wardens[dest] = k; log(state, `${q2.name}'s knight is pushed back along the road.`, { kind: 'build', pid: k.owner, v: dest, warden: true }); }
  else { q2.wardensLeft++; log(state, `${q2.name}'s knight has nowhere to go and leaves the board.`, { kind: 'card', pid: k.owner }); }
}
function takeRandomCard(state, from, to) {
  const pool = [];
  for (const k of RES) for (let i = 0; i < from.res[k]; i++) pool.push(k);
  if (isTK(state)) for (const k of WK) for (let i = 0; i < (from.wares[k] || 0); i++) pool.push(k);
  if (!pool.length) return null;
  const r = pool[Math.floor(rand(state) * pool.length)];
  if (RES.includes(r)) { from.res[r]--; to.res[r]++; } else { from.wares[r]--; to.wares[r]++; }
  return r;
}
function dropRandom(state, p, n) {
  for (let i = 0; i < n; i++) {
    const pool = [];
    for (const k of RES) for (let j = 0; j < p.res[k]; j++) pool.push(k);
    if (isTK(state)) for (const k of WK) for (let j = 0; j < (p.wares[k] || 0); j++) pool.push(k);
    if (!pool.length) return;
    const r = pool[Math.floor(rand(state) * pool.length)];
    if (RES.includes(r)) { p.res[r]--; state.bank[r]++; } else p.wares[r]--;
  }
}
// most plentiful card a player would give up (bots and "their choice" effects)
function giveCards(state, from, to, n) {
  for (let i = 0; i < n; i++) {
    const opts = [...RES.map(k => [k, from.res[k]]), ...(isTK(state) ? WK.map(k => [k, from.wares[k] || 0]) : [])].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    if (!opts.length) return;
    const k = opts[0][0];
    if (RES.includes(k)) { from.res[k]--; to.res[k]++; } else { from.wares[k]--; to.wares[k]++; }
  }
}
function drawProg(state, pid, track) {
  const d = state.prog[track]; if (!d || !d.length) return null;
  const card = d.pop(), p = state.players[pid];
  if (PROG[card].vp) { p.vpCards = (p.vpCards || 0) + 1; log(state, `${p.name} reveals ${PROG[card].name} (+1 point)!`, { kind: 'bonus', pid }); return card; }
  p.prog.push({ type: card, turn: state.turn });
  if (p.prog.length > PROG_LIMIT) {
    if (p.kind === 'bot') { const i = p.prog.findIndex(c => ['diviner', 'hoist', 'mason'].includes(c.type)); const [x] = p.prog.splice(i >= 0 ? i : 0, 1); state.prog[PROG[x.type].track].unshift(x.type); }
    else p.trim = true;
  }
  return card;
}
function gateDraws(state, face, red) {
  const got = [];
  const n = state.turnOrder.length, start = state.turnOrder.indexOf(state.current);
  for (let i = 0; i < n; i++) {
    const q = state.players[state.turnOrder[(start + i) % n]];
    const lvl = q.halls[face] || 0;
    if (lvl >= 1 && red <= lvl + 1 && drawProg(state, q.id, face)) got.push(q.name);
  }
  log(state, `The ${TK[face].name} gate opens (red ${red}).${got.length ? ' ' + got.join(', ') + ' draw' + (got.length === 1 ? 's' : '') + ' a progress card.' : ' Nobody draws.'}`, { kind: 'gate', quiet: !got.length });
}
function placeMetro(state, pid, k) {
  const p = state.players[pid], lvl = p.halls[k], m = state.metro[k];
  if (lvl < 4 || (m && m.pid === pid)) return '';
  if (m && !(lvl === 5 && state.players[m.pid].halls[k] < 5)) return '';
  const spot = Object.entries(state.buildings).find(([, b]) => b.owner === pid && b.type === 'town' && !b.metro);
  if (!spot) return '';
  let extra = '';
  if (m) { delete state.buildings[m.v].metro; extra = ` from ${state.players[m.pid].name}`; }
  state.buildings[spot[0]].metro = k; state.metro[k] = { pid, v: +spot[0] };
  return ` and takes the ${TK[k].name} Metropolis${extra} (+2 points)`;
}
function tkAttack(state) {
  const str = raidStrength(state);
  const def = state.players.map(q => defenseOf(state, q.id));
  const total = def.reduce((a, b) => a + b, 0);
  let msg;
  if (total >= str) {
    const best = Math.max(...def);
    const top = state.players.filter(q => def[q.id] === best && best > 0);
    if (top.length === 1) { top[0].shields++; msg = `Raiders (${str}) are beaten back by the knights (${total})! ${top[0].name} is named Defender of the Realm (+1 point).`; }
    else {
      for (const q of top) { const t = Object.keys(TK).sort((a, b) => q.halls[b] - q.halls[a]).find(t => state.prog[t].length); if (t) drawProg(state, q.id, t); }
      msg = `Raiders (${str}) are beaten back by the knights (${total})!${top.length ? ' ' + top.map(q => q.name).join(' and ') + ' each draw a progress card.' : ''}`;
    }
  } else {
    const owners = state.players.filter(q => Object.values(state.buildings).some(b => b.owner === q.id && b.type === 'town' && !b.metro));
    const low = owners.length ? Math.min(...owners.map(q => def[q.id])) : 0;
    const hit = owners.filter(q => def[q.id] === low);
    for (const q of hit) {
      const spot = Object.entries(state.buildings).filter(([, b]) => b.owner === q.id && b.type === 'town' && !b.metro).sort(([, a], [, b]) => (a.wall ? 1 : 0) - (b.wall ? 1 : 0))[0];
      const b = spot[1]; b.type = 'village'; delete b.wall; q.townsLeft++; if (q.villagesLeft > 0) q.villagesLeft--; else q.villageDebt = (q.villageDebt || 0) + 1; // no village piece free: the next one freed pays it back
      log(state, `🔥 The raiders sack one of ${q.name}'s towns. It falls back to a village.`, { kind: 'raidland', pid: q.id, v: +spot[0] });
    }
    msg = `Raiders (${str}) overrun the knights (${total})!${hit.length ? ' ' + hit.map(q => q.name).join(' and ') + (hit.length === 1 ? ' loses a town.' : ' each lose a town.') : ' No town can be taken.'}`;
  }
  for (const w of Object.values(state.wardens)) w.active = false;
  state.raid.last = { turn: state.turn, str, total, won: total >= str };
  const first = !state.raid.count;
  state.raid.count = (state.raid.count || 0) + 1; if (!state.raid.last.won) state.raid.lost = (state.raid.lost || 0) + 1;
  log(state, '🏴 ' + msg + (first ? ' The bandit is free to roam from now on.' : ''), { kind: 'raidland' });
}
export function openRoads(state) {
  const B = state.board;
  return Object.keys(state.roads).map(Number).filter(e => {
    const o = state.roads[e];
    return B.edges[e].v.some(v => { const b = state.buildings[v]; if (b && b.owner === o) return false; return !B.vertices[v].edges.some(x => x !== e && state.roads[x] === o); });
  });
}
export function merchantSpots(state, pid) {
  const B = state.board;
  return B.hexes.filter(h => TERRAIN[h.terrain] && TERRAIN[h.terrain].res && h.vertices.some(v => state.buildings[v] && state.buildings[v].owner === pid)).map(h => h.id);
}
const SWAPPABLE = t => t && ![2, 6, 8, 12].includes(t);
export function progTargets(state, pid, card) {
  const p = state.players[pid];
  if (card === 'mtrader' || card === 'feast') return state.players.filter(q => q.id !== pid && visibleVP(state, q.id) > visibleVP(state, pid)).map(q => q.id);
  if (card === 'turncoat') return state.players.filter(q => q.id !== pid && Object.values(state.wardens).some(w => w.owner === q.id)).map(q => q.id);
  if (card === 'snoop') return state.players.filter(q => q.id !== pid && (q.prog ? q.prog.length : q.progCount)).map(q => q.id);
  if (card === 'scheme') return Object.entries(state.wardens).filter(([v, w]) => w.owner !== pid && state.board.vertices[v].edges.some(e => state.roads[e] === pid)).map(([v]) => +v);
  if (card === 'envoy') return openRoads(state);
  if (card === 'trader') return merchantSpots(state, pid);
  if (card === 'tinkerer') return state.board.hexes.filter(h => SWAPPABLE(h.token)).map(h => h.id);
  if (card === 'smith') return Object.entries(state.wardens).filter(([, w]) => w.owner === pid && w.promoted !== state.turn && w.rank < wardenMaxRank(state, pid) && knightCount(state, pid, w.rank + 1) < 2).map(([v]) => +v);
  void p; return null;
}

// ---------- actions ----------
const ok = () => ({ ok: true });
const err = e => ({ ok: false, error: e });

export function apply(state, pid, a) {
  if (!a || typeof a.type !== 'string') return err('Bad action');
  if (state.phase === 'over') return err('Game is over');
  const fn = ACTIONS[a.type];
  if (!fn) return err('Unknown action');
  // board ids arrive from other phones as JSON: "12" means 12, and nothing else that looks like an id slips through
  a = { ...a };
  for (const k of ['at', 'hex', 'vertex', 'edge', 'from', 'to', 'target', 'id', 'with']) {
    if (typeof a[k] === 'string' && /^\d+$/.test(a[k])) a[k] = +a[k];
    else if (typeof a[k] === 'number' && !Number.isInteger(a[k])) return err('Bad move');
  }
  const before = state.seq;
  let r;
  // safety net: a malformed move must never crash the game loop
  try { r = fn(state, pid, a); } catch (e) { if (typeof console !== 'undefined') console.error('action failed', a && a.type, e); return err('That move didn\'t work'); }
  if (!r) return err('That move didn\'t work');
  if (r.ok) { state.seq = before + 1; checkWin(state); }
  return r;
}

function isTurn(state, pid) { return state.current === pid; }
function bump(state) {}

const ACTIONS = {
  // ----- Towns & Knights actions -----
  playProg(state, pid, { card, res, target, dice }) {
    if (!isTK(state) || !isTurn(state, pid)) return err('Not now');
    const p = state.players[pid], C = PROG[card];
    const idx = p.prog.findIndex(c => c.type === card);
    if (!C || idx < 0) return err('You don\'t have that card');
    if (C.preRoll ? state.phase !== 'roll' : state.phase !== 'main') return err(C.preRoll ? 'Play it before you roll' : 'Roll first');
    const opp = state.players.filter(q => q.id !== pid);
    const done = (txt, extra) => { p.prog.splice(idx, 1); state.prog[C.track].unshift(card); log(state, `${p.name} plays ${C.name}${txt ? ': ' + txt : ''}.`, { kind: 'card', pid, ...(extra || {}) }); return ok(); };
    switch (card) {
      case 'diviner': {
        if (!dice || ![0, 1].every(i => dice[i] >= 1 && dice[i] <= 6)) return err('Pick both dice');
        state.diviner = [dice[0] | 0, dice[1] | 0];
        return done(`white ${dice[0]}, red ${dice[1]}`);
      }
      case 'tharbor': {
        const give = RES.filter(k => p.res[k] > 0).sort((a, b) => p.res[b] - p.res[a]);
        let n = 0;
        for (const q of opp) { const w = WK.filter(k => q.wares[k] > 0).sort((a, b) => q.wares[b] - q.wares[a])[0]; const r = RES.filter(k => p.res[k] > 0).sort((a, b) => p.res[b] - p.res[a])[0]; if (!w || !r) continue; q.wares[w]--; p.wares[w]++; p.res[r]--; q.res[r]++; n++; }
        void give; return done(`${n} swap${n === 1 ? '' : 's'}`);
      }
      case 'mtrader': case 'snoop': {
        if (!progTargets(state, pid, card).includes(target)) return err(card === 'snoop' ? 'Pick a player with progress cards' : 'Pick a player with more points');
        const q = state.players[target];
        if (card === 'mtrader' && !handSize(state, q)) return done(`${q.name} has no cards`);
        p.prog.splice(idx, 1); state.prog[C.track].unshift(card);
        log(state, `${p.name} plays ${C.name} on ${q.name}.`, { kind: 'card', pid });
        state.pick = { pid, card, kind: 'hand', target, n: card === 'snoop' ? 1 : Math.min(2, handSize(state, q)), targets: [] };
        state.phase = 'pick';
        return ok();
      }
      case 'tfleet': {
        if (!RES.includes(res) && !WK.includes(res)) return err('Pick a resource or commodity');
        state.fleet = { pid, k: res, turn: state.turn };
        return done(`${RES.includes(res) ? res : WARES[res].name} trades 2:1 this turn`);
      }
      case 'rcorner': {
        if (!RES.includes(res)) return err('Pick a resource');
        let n = 0; for (const q of opp) { const t = Math.min(2, q.res[res]); q.res[res] -= t; p.res[res] += t; n += t; }
        return done(`collects ${n} ${res}`);
      }
      case 'gcorner': {
        if (!WK.includes(res)) return err('Pick a commodity');
        let n = 0; for (const q of opp) if (q.wares[res] > 0) { q.wares[res]--; p.wares[res]++; n++; }
        return done(`collects ${n} ${WARES[res].name.toLowerCase()}`);
      }
      case 'abbot': {
        if (robberLocked(state)) return err('The bandit stays put until the raiders first land');
        p.prog.splice(idx, 1); state.prog[C.track].unshift(card);
        log(state, `${p.name} plays Abbot.`, { kind: 'card', pid });
        state.banditMode = 'abbot'; state.returnPhase = 'main'; state.phase = 'bandit';
        return ok();
      }
      case 'turncoat': {
        if (!progTargets(state, pid, card).includes(target)) return err('Pick a player with a knight');
        const ks = Object.entries(state.wardens).filter(([, w]) => w.owner === target).sort(([, a], [, b]) => a.rank - b.rank);
        const [v, w] = ks[0]; delete state.wardens[v]; state.players[target].wardensLeft++;
        let rank = w.rank; while (rank > 0 && knightCount(state, pid, rank) >= 2) rank--;
        if (rank > 0 && p.wardensLeft && legalWardenSpots(state, pid).length) p.freeKnight = rank;
        return done(`${state.players[target].name} loses a ${KNIGHT_NAMES[w.rank].toLowerCase()}${p.freeKnight ? '; place yours' : ''}`);
      }
      case 'warchief': { let n = 0; for (const w of Object.values(state.wardens)) if (w.owner === pid && !w.active) { w.active = true; w.actTurn = state.turn; n++; } return done(`${n} knight${n === 1 ? '' : 's'} activated`); }
      case 'wrecker': {
        const me = visibleVP(state, pid), hit = [];
        for (const q of opp) if (visibleVP(state, q.id) >= me) { const n = Math.floor(handSize(state, q) / 2); if (n) { dropRandom(state, q, n); hit.push(`${q.name} −${n}`); } }
        return done(hit.join(', ') || 'nobody discards');
      }
      case 'feast': {
        const me = visibleVP(state, pid), from = [];
        for (const q of opp) if (visibleVP(state, q.id) > me && handSize(state, q)) { giveCards(state, q, p, 2); from.push(q.name); }
        return done(from.length ? `gifts from ${from.join(', ')}` : 'nobody is ahead');
      }
      case 'hoist': p.hoist = state.turn; return done('next improvement costs 1 less');
      case 'mason': if (!legalWalls(state, pid).length) return err('No town can take a wall'); p.freeWall = true; return done('a free wall');
      case 'herbalist': if (!legalTowns(state, pid).length) return err('You have no village to upgrade'); p.herbal = state.turn; return done('a cheap town this turn');
      case 'watermill': case 'quarry': {
        const t = card === 'watermill' ? 'fields' : 'mountains', r = card === 'watermill' ? 'grain' : 'ore';
        const hs = state.board.hexes.filter(h => h.terrain === t && h.vertices.some(v => state.buildings[v] && state.buildings[v].owner === pid));
        const n = Math.min(state.bank[r], 2 * hs.length); p.res[r] += n; state.bank[r] -= n;
        return done(`${n} ${r}`);
      }
      case 'roadcrew': {
        if (!p.roadsLeft && !p.shipsLeft) return err('No roads left');
        const r = done('');
        state.roadBuilding = Math.min(2, p.roadsLeft + (p.shipsLeft || 0)); state.phase = 'roadwork';
        if (!legalRoads(state, pid).length && !legalShips(state, pid).length) { state.phase = 'main'; state.roadBuilding = 0; }
        return r;
      }
      case 'smith': {
        if (!progTargets(state, pid, card).length) return err('No knight can be promoted');
        p.freePromote = 2; return done('2 free promotions');
      }
      case 'trader': case 'envoy': case 'scheme': case 'tinkerer': {
        const t = progTargets(state, pid, card);
        if (!t.length) return err('Nothing to target');
        p.prog.splice(idx, 1); state.prog[C.track].unshift(card);
        log(state, `${p.name} plays ${C.name}.`, { kind: 'card', pid });
        state.pick = { pid, card, kind: card === 'scheme' ? 'vertex' : card === 'envoy' ? 'edge' : 'hex', targets: t, first: null };
        state.phase = 'pick';
        return ok();
      }
    }
    return err('Unknown card');
  },
  pickTarget(state, pid, { id, take }) {
    const pk = state.pick;
    if (state.phase !== 'pick' || !pk || pk.pid !== pid) return err('Not now');
    if (pk.kind === 'hand') {
      const q = state.players[pk.target], picks = Array.isArray(take) ? take : [];
      const p0 = state.players[pid];
      if (pk.card === 'snoop') {
        const i = q.prog.findIndex(c => c.type === picks[0]); if (i < 0) return err('Pick one of their cards');
        const [c] = q.prog.splice(i, 1); p0.prog.push(c);
        if (p0.prog.length > PROG_LIMIT) { if (p0.kind === 'bot') { const [x] = p0.prog.splice(0, 1); state.prog[PROG[x.type].track].unshift(x.type); } else p0.trim = true; }
        log(state, `${p0.name} takes a progress card from ${q.name}.`, { kind: 'card', pid, secretCard: PROG[c.type].name });
      } else {
        if (picks.length !== pk.n) return err(`Pick ${pk.n} card${pk.n > 1 ? 's' : ''}`);
        const need = {}; for (const k of picks) need[k] = (need[k] || 0) + 1;
        if (!hasAll(state, q, need) || Object.keys(need).some(k => !tradeKeys(state).includes(k))) return err('They don\'t have those');
        for (const k of picks) { if (RES.includes(k)) { q.res[k]--; p0.res[k]++; } else { q.wares[k]--; p0.wares[k]++; } }
        log(state, `${p0.name} takes ${picks.length} card${picks.length > 1 ? 's' : ''} from ${q.name}.`, { kind: 'steal', from: pk.target, to: pid });
      }
      state.pick = null; state.phase = 'main'; return ok();
    }
    if (!pk.targets.includes(id)) return err('Not a valid choice');
    const p = state.players[pid];
    const end = () => { state.pick = null; state.phase = 'main'; return ok(); };
    if (pk.card === 'trader') {
      const prev = state.merchant;
      state.merchant = { pid, hex: id };
      log(state, `${p.name} sets up the Trader on ${TERRAIN[state.board.hexes[id].terrain].name || 'a tile'}${prev && prev.pid !== pid ? `, taking him from ${state.players[prev.pid].name}` : ''}.`, { kind: 'card', pid, hex: id });
      return end();
    }
    if (pk.card === 'envoy') {
      const o = state.roads[id]; delete state.roads[id]; state.players[o].roadsLeft++;
      log(state, `${p.name}'s envoy removes ${o === pid ? 'one of their own roads' : state.players[o].name + '\'s road'}.`, { kind: 'card', pid, e: id });
      updateLongestRoad(state);
      if (o === pid) { state.pick = null; state.roadBuilding = 1; state.phase = 'roadwork'; return ok(); }
      return end();
    }
    if (pk.card === 'scheme') {
      const w = state.wardens[id];
      log(state, `${p.name} schemes against ${state.players[w.owner].name}'s knight.`, { kind: 'card', pid });
      displaceKnight(state, id); updateLongestRoad(state);
      return end();
    }
    if (pk.card === 'tinkerer') {
      if (pk.first === null) { pk.first = id; pk.targets = pk.targets.filter(h => h !== id); return ok(); }
      const a = state.board.hexes[pk.first], b = state.board.hexes[id];
      [a.token, b.token] = [b.token, a.token]; state.boardVer = (state.boardVer || 0) + 1;
      log(state, `${p.name} swaps the ${b.token} and the ${a.token}.`, { kind: 'card', pid });
      return end();
    }
    return err('Unknown pick');
  },
  cancelPick(state, pid) {
    if (state.phase !== 'pick' || !state.pick || state.pick.pid !== pid) return err('Not now');
    if (state.pick.card === 'tinkerer' && state.pick.first !== null) return err('Pick the second token');
    if (state.pick.kind === 'hand') return err('Pick the cards to take');
    state.pick = null; state.phase = 'main'; return ok();
  },
  trimProg(state, pid, { card }) {
    const p = state.players[pid];
    if (!isTK(state) || p.prog.length <= PROG_LIMIT) return err('Not now');
    const i = p.prog.findIndex(c => c.type === card); if (i < 0) return err('You don\'t have that card');
    const [x] = p.prog.splice(i, 1); state.prog[PROG[x.type].track].unshift(x.type);
    if (p.prog.length <= PROG_LIMIT) p.trim = false;
    log(state, `${p.name} discards a progress card.`, { kind: 'quiet', quiet: true });
    return ok();
  },
  activateKnight(state, pid, { at }) { return ACTIONS.build(state, pid, { what: 'rally', at }); },
  moveKnight(state, pid, { from, to }) {
    if (!isTurn(state, pid) || state.phase !== 'main') return err('Not now');
    const w = state.wardens[from];
    if (!w || w.owner !== pid) return err('Pick one of your knights');
    if (!canKnightAct(state, w)) return err(w.active ? 'A knight can\'t act the turn it is activated' : 'Activate the knight first');
    if (!knightMoveTargets(state, pid, from).includes(to)) return err('The knight can\'t reach there');
    const other = state.wardens[to];
    if (other) displaceKnight(state, to);
    delete state.wardens[from]; state.wardens[to] = w; w.active = false;
    log(state, `${state.players[pid].name}'s knight ${other ? 'pushes out a rival knight' : 'rides to a new post'}.`, { kind: 'build', pid, v: to, warden: true });
    updateLongestRoad(state);
    return ok();
  },
  placeVillage(state, pid, { vertex }) {
    if (state.phase !== 'setup' || !isTurn(state, pid) || state.setup.step !== 'village') return err('Not now');
    if (!canVillage(state, pid, vertex, true)) return err('Too close to another building');
    const p = state.players[pid];
    const second = state.setup.idx >= state.players.length;
    const asTown = second && isTK(state);
    state.buildings[vertex] = { owner: pid, type: asTown ? 'town' : 'village' };
    if (asTown) p.townsLeft--; else p.villagesLeft--;
    state.setup.step = 'road'; state.setup.lastVertex = vertex;
    if (second) {
      const got = [];
      for (const h of state.board.vertices[vertex].hexes) {
        const r = TERRAIN[state.board.hexes[h].terrain].res;
        if (r && state.bank[r] > 0) { p.res[r]++; state.bank[r]--; got.push(r); }
      }
      log(state, `${p.name} founds a ${asTown ? 'town' : 'village'}${got.length ? ' and collects ' + got.join(', ') : ''}.`, { kind: 'build', res: got, pid, v: vertex });
    } else log(state, `${p.name} founds a village.`, { kind: 'build', pid, v: vertex });
    return ok();
  },
  placeShip(state, pid, { edge }) {
    if (state.phase === 'roadwork') return buildShip(state, pid, edge, true);
    if (state.phase === 'setup' && isTurn(state, pid) && state.setup.step === 'road' && state.options.voyages) {
      if (!state.board.edges[edge] || !state.board.edges[edge].v.includes(state.setup.lastVertex) || !canShip(state, pid, edge)) return err('The ship must touch your new building');
      const p = state.players[pid];
      state.ships[edge] = pid; p.shipsLeft--; (state.shipBuilt || (state.shipBuilt = {}))[edge] = 0;
      log(state, `${p.name} launches a ship.`, { kind: 'build', pid, e: edge, ship: true, quiet: true });
      reveal(state, pid, edge);
      return finishSetupStep(state);
    }
    return err('Not now');
  },
  placeRoad(state, pid, { edge }) {
    if (state.phase === 'roadwork') return buildRoad(state, pid, edge, true);
    if (state.phase !== 'setup' || !isTurn(state, pid) || state.setup.step !== 'road') return err('Not now');
    if (!canRoad(state, pid, edge, state.setup.lastVertex)) return err('Road must touch your new village');
    state.roads[edge] = pid; state.players[pid].roadsLeft--;
    log(state, `${state.players[pid].name} lays a road.`, { kind: 'build', pid, e: edge, quiet: true });
    reveal(state, pid, edge);
    return finishSetupStep(state);
  },
  roll(state, pid) {
    if (state.phase !== 'roll' || !isTurn(state, pid)) return err('Not now');
    if (state.players[pid].trim) return err('Discard down to 4 progress cards first');
    let d1 = 1 + Math.floor(rand(state) * 6), d2 = 1 + Math.floor(rand(state) * 6);
    if (state.diviner) { [d1, d2] = state.diviner; state.diviner = null; }
    const tk = isTK(state), ev = tk ? EVENT_FACES[Math.floor(rand(state) * 6)] : null;
    state.event = ev;
    const sum = d1 + d2;
    state.dice = [d1, d2]; state.rolled = true;
    state.rollHist[sum] = (state.rollHist[sum] || 0) + 1;
    const p = state.players[pid];
    if (ev === 'ship') advanceRaid(state);
    if (sum === 7) {
      const locked = robberLocked(state);
      log(state, `${p.name} rolls 7${locked ? '. The bandit waits for the raiders.' : ' — the bandit stirs!'}`, { kind: 'roll', dice: state.dice, event: ev, pid });
      if (ev && ev !== 'ship') gateDraws(state, ev, d2);
      const discard = {};
      for (const q of state.players) {
        const c = handSize(state, q);
        if (c > handLimit(state, q.id)) discard[q.id] = Math.floor(c / 2);
      }
      state.returnPhase = 'main';
      const next = locked ? 'main' : 'bandit';
      if (Object.keys(discard).length) { state.discard = discard; state.phase = 'discard'; state.afterDiscard = next; }
      else state.phase = next;
      return ok();
    }
    // production
    const gains = state.players.map(() => emptyRes());
    const gold = {};
    const wareGain = state.players.map(() => ({ yarn: 0, parchment: 0, steel: 0 }));
    const wareOf = t => state.options.wardens ? Object.keys(WARES).find(k => WARES[k].from === t) : null;
    for (const h of state.board.hexes) {
      if (h.token !== sum || h.id === state.bandit || !isLand(h.terrain)) continue;
      const r = TERRAIN[h.terrain].res;
      for (const v of h.vertices) {
        const b = state.buildings[v];
        if (!b) continue;
        let n = b.type === 'town' ? 2 : 1;
        const wk = b.type === 'town' ? wareOf(h.terrain) : null;
        if (wk) { n = 1; wareGain[b.owner][wk]++; }
        if (h.terrain === 'gold') gold[b.owner] = (gold[b.owner] || 0) + n;
        else if (r) gains[b.owner][r] += n;
      }
    }
    for (const r of RES) {
      const need = gains.reduce((s, g) => s + g[r], 0);
      if (need > state.bank[r]) {
        const takers = gains.filter(g => g[r] > 0);
        if (takers.length > 1) { gains.forEach(g => { g[r] = 0; }); log(state, `The bank is short on ${r}; nobody gets any.`); }
        else takers.forEach(g => { g[r] = state.bank[r]; });
      }
    }
    const parts = [];
    gains.forEach((g, i) => {
      const got = [];
      for (const r of RES) if (g[r]) { state.players[i].res[r] += g[r]; state.bank[r] -= g[r]; got.push(`${g[r]} ${r}`); }
      for (const wk of Object.keys(WARES)) if (wareGain[i][wk]) { state.players[i].wares[wk] += wareGain[i][wk]; got.push(`${wareGain[i][wk]} ${WARES[wk].name.toLowerCase()}`); }
      if (got.length) parts.push(`${state.players[i].name}: ${got.join(', ')}`);
    });
    for (const o of Object.keys(gold)) parts.push(`${state.players[o].name}: ${gold[o]} gold`);
    log(state, `${p.name} rolls ${sum}.${parts.length ? ' ' + parts.join(' · ') : ' Nothing produced.'}`, { kind: 'roll', dice: state.dice, event: ev, pid, gains, hexes: state.board.hexes.filter(h => h.token === sum && h.id !== state.bandit).map(h => h.id) });
    if (state.options.isles) for (const hm of state.hamlets) {
      if (hm.token !== sum) continue;
      const who = new Set();
      const b = state.buildings[hm.v]; if (b) who.add(b.owner);
      for (const a of state.board.vertices[hm.v].adj) { const bb = state.buildings[a]; if (bb) who.add(bb.owner); }
      for (const e of state.board.vertices[hm.v].edges) if (state.ships[e] !== undefined) who.add(state.ships[e]);
      for (const o of who) { state.players[o].cloth++; }
      if (who.size) log(state, `🧵 The weavers trade cloth with ${[...who].map(o => state.players[o].name).join(', ')}.`, { kind: 'cloth' });
    }
    state.phase = 'main';
    if (tk) {
      state.goldWhy = {};
      gains.forEach((g, i) => { const q = state.players[i]; if (q.halls.scholar >= 3 && !sumRes(g) && !gold[i] && !WK.some(k => wareGain[i][k])) { gold[i] = 1; state.goldWhy[i] = 'aqueduct'; } });
      if (ev && ev !== 'ship') gateDraws(state, ev, d2);
    }
    if (Object.keys(gold).length) { state.goldPick = gold; state.phase = 'gold'; }
    return ok();
  },
  discard(state, pid, { res }) {
    if (state.phase !== 'discard' || !(pid in state.discard)) return err('Not now');
    const need = state.discard[pid];
    const p = state.players[pid];
    const wk = isTK(state) ? WK : [];
    const tot = sumRes(res || {}) + wk.reduce((s, k) => s + ((res && res[k]) || 0), 0);
    if (!res || tot !== need) return err(`Choose exactly ${need} cards`);
    if (!RES.every(k => (res[k] || 0) >= 0 && (res[k] || 0) <= p.res[k]) || !wk.every(k => (res[k] || 0) >= 0 && (res[k] || 0) <= (p.wares[k] || 0))) return err('You don\'t have those');
    for (const k of RES) { p.res[k] -= res[k] || 0; state.bank[k] += res[k] || 0; }
    for (const k of wk) p.wares[k] -= res[k] || 0;
    delete state.discard[pid];
    log(state, `${p.name} discards ${need}.`);
    if (!Object.keys(state.discard).length) { state.discard = null; state.phase = state.afterDiscard || 'bandit'; state.afterDiscard = null; }
    return ok();
  },
  pickGold(state, pid, { res }) {
    if (state.phase !== 'gold' || !(pid in state.goldPick)) return err('Not now');
    const n = Math.min(state.goldPick[pid], sumRes(state.bank));
    if (!res || sumRes(res) !== n) return err(`Pick ${n} resource${n > 1 ? 's' : ''}`);
    if (!RES.every(k => (res[k] || 0) >= 0 && (res[k] || 0) <= state.bank[k])) return err('The bank is short');
    const p = state.players[pid];
    for (const k of RES) { p.res[k] += res[k] || 0; state.bank[k] -= res[k] || 0; }
    log(state, `${p.name} mines gold for ${fmt(res)}.`, { kind: 'gold', pid, res });
    delete state.goldPick[pid];
    if (!Object.keys(state.goldPick).length) { state.goldPick = null; state.phase = 'main'; }
    return ok();
  },
  moveBandit(state, pid, { hex, target }) {
    if (state.phase !== 'bandit' || !isTurn(state, pid)) return err('Not now');
    if (!state.board.hexes[hex]) return err('Bad tile');
    if (!banditAllowed(state, pid, hex)) {
      // if no hex is allowed under friendly rule, allow any other hex
      const any = state.board.hexes.some(h => banditAllowed(state, pid, h.id));
      if (any || hex === state.bandit) return err('The bandit can\'t go there');
    }
    const sea = seaHex(state, hex);
    if (sea) state.raider = hex; else state.bandit = hex;
    const p = state.players[pid];
    if (state.banditMode === 'abbot') {
      state.banditMode = null;
      const from = [];
      for (const o of new Set(state.board.hexes[hex].vertices.map(v => state.buildings[v]).filter(b => b && b.owner !== pid).map(b => b.owner))) if (takeRandomCard(state, state.players[o], p)) from.push(state.players[o].name);
      log(state, `${p.name}'s abbot moves the bandit${from.length ? ' and collects a card from ' + from.join(', ') : ''}.`, { kind: 'bandit', hex });
      state.phase = state.returnPhase || 'main'; state.returnPhase = null;
      return ok();
    }
    const targets = stealTargets(state, pid, hex);
    let msg = `${p.name} moves the ${sea ? 'sea raider' : 'bandit'}`;
    if (targets.length) {
      const t = targets.includes(target) ? target : (targets.length === 1 ? targets[0] : null);
      if (t === null) return err('Choose who to steal from');
      const q = state.players[t];
      const r = takeRandomCard(state, q, p);
      msg += ` and takes a card from ${q.name}`;
      log(state, msg + '.', { kind: 'steal', from: t, to: pid, secret: r, hex });
    } else log(state, msg + '.', { kind: 'bandit', hex });
    state.phase = state.returnPhase || 'main';
    state.returnPhase = null;
    return ok();
  },
  stormFort(state, pid, { at }) {
    if (!isTurn(state, pid) || state.phase !== 'main') return err('Not now');
    if (state.stormed) return err('One attack per turn');
    if (!stormable(state, pid).includes(at)) return err('Bring a ship next to the fort first');
    const p = state.players[pid];
    if (!hasRes(p.res, COST.storm)) return err('Storming costs 1 ore and 1 grain');
    payRes(state, p, COST.storm); state.stormed = true;
    const f = state.forts.find(x => x.v === at);
    const d = 1 + Math.floor(rand(state) * 6);
    if (d >= 4) {
      f.hits++;
      if (f.hits >= 2) {
        state.forts = state.forts.filter(x => x !== f);
        p.fortsTaken++;
        if (p.villagesLeft) { state.buildings[at] = { owner: pid, type: 'village' }; p.villagesLeft--; charter(state, pid, at); rescueCheck(state, pid, [at]); }
        const got = [];
        for (let i = 0; i < 2; i++) { const pool = RES.filter(k => state.bank[k] > 0); if (!pool.length) break; const k = pool[Math.floor(rand(state) * pool.length)]; p.res[k]++; state.bank[k]--; got.push(k); }
        log(state, `🏴‍☠️ ${p.name} captures a pirate fort (rolled ${d})! It becomes their village, with ${got.join(' and ') || 'no'} plunder.`, { kind: 'build', pid, v: at });
        updateLongestRoad(state);
      } else log(state, `⚔️ ${p.name} storms a pirate fort and breaches the wall (rolled ${d}). One more hit takes it.`, { kind: 'card', pid });
    } else log(state, `⚔️ ${p.name} storms a pirate fort but is driven back (rolled ${d}).`, { kind: 'card', pid });
    return ok();
  },
  chaseBandit(state, pid, { at }) {
    if (!isTurn(state, pid) || state.phase !== 'main') return err('Not now');
    if (robberLocked(state)) return err('The bandit stays put until the raiders first land');
    if (!chaseTargets(state, pid).includes(at)) return err('That knight can\'t reach the bandit');
    const w = state.wardens[at];
    w.used = state.turn; w.active = false;
    log(state, `${state.players[pid].name}'s knight chases off the bandit!`, { kind: 'card', pid });
    state.returnPhase = 'main'; state.phase = 'bandit';
    return ok();
  },
  moveShip(state, pid, { from, to }) {
    if (!isTurn(state, pid) || state.phase !== 'main') return err('Not now');
    if ((state.shipMoved || 0) >= sailMoves(state, pid)) return err('You already set sail this turn');
    if (!movableShips(state, pid).includes(from)) return err('That ship can\'t move');
    if (!shipMoveTargets(state, pid, from).includes(to)) return err('Can\'t sail there');
    const p = state.players[pid];
    delete state.ships[from];
    state.ships[to] = pid; state.shipMoved = (state.shipMoved || 0) + 1;
    (state.shipBuilt || (state.shipBuilt = {}))[to] = state.shipBuilt[from];
    log(state, `${p.name} sets sail.`, { kind: 'build', pid, e: to, ship: true });
    reveal(state, pid, to);
    rescueCheck(state, pid, state.board.edges[to].v);
    updateLongestRoad(state);
    return ok();
  },
  build(state, pid, { what, at }) {
    const inExtra = state.phase === 'extra' && state.extra.queue[0] === pid;
    if (!inExtra && (state.phase !== 'main' || !isTurn(state, pid))) return err('Not now');
    const p = state.players[pid];
    if (what === 'road') return buildRoad(state, pid, at, false);
    if (what === 'ship') return buildShip(state, pid, at, false);
    if (what === 'village') {
      if (!p.villagesLeft) return err('No villages left');
      if (!hasRes(p.res, COST.village)) return err('Not enough resources');
      if (!canVillage(state, pid, at, false)) return err('Can\'t build there');
      payRes(state, p, COST.village);
      state.buildings[at] = { owner: pid, type: 'village' };
      p.villagesLeft--;
      log(state, `${p.name} builds a village.`, { kind: 'build', pid, v: at });
      if (state.rivers.length && state.board.vertices[at].edges.some(e => state.rivers.includes(e))) coin(state, p, 1, 'for a riverside village');
      charter(state, pid, at);
      rescueCheck(state, pid, [at]);
      updateLongestRoad(state);
      return ok();
    }
    if (what === 'town') {
      if (!p.townsLeft) return err('No towns left');
      const tc = costOf(state, pid, 'town');
      if (!hasRes(p.res, tc)) return err('Not enough resources');
      const b = state.buildings[at];
      if (!b || b.owner !== pid || b.type !== 'village') return err('Upgrade one of your villages');
      payRes(state, p, tc); if (tc !== COST.town) p.herbal = null;
      b.type = 'town'; p.townsLeft--; if (p.villageDebt > 0) p.villageDebt--; else p.villagesLeft++;
      log(state, `${p.name} upgrades to a town.`, { kind: 'build', pid, v: at });
      if (state.rivers.length && state.board.vertices[at].edges.some(e => state.rivers.includes(e))) coin(state, p, 1, 'for a riverside town');
      return ok();
    }
    if (what === 'card') {
      if (isTK(state)) return err('Progress cards come from the event die');
      if (!state.deck.length) return err('No cards left');
      if (!hasRes(p.res, costOf(state, pid, 'card'))) return err('Not enough resources');
      payRes(state, p, costOf(state, pid, 'card'));
      const type = state.deck.pop();
      p.dev.push({ type, turn: state.turn });
      log(state, `${p.name} buys a fortune card.`, { kind: 'buycard', secretCard: type, pid });
      return ok();
    }
    if (what === 'light') {
      if (!state.options.isles) return err('Not in this game');
      if (p.light >= 4) return err('Your lighthouse is finished');
      if (!Object.keys(state.buildings).some(v => state.buildings[v].owner === pid && state.board.vertices[v].harbor)) return err('Needs a village or town on a harbor');
      const c = LIGHT_STAGES[p.light];
      if (!hasRes(p.res, c)) return err('Not enough resources');
      payRes(state, p, c); p.light++;
      let extra = '';
      if (p.light === 4) { extra = ' The lighthouse is lit (+2 points)'; if (state.lightFirst === null) { state.lightFirst = pid; extra += ', first in the realm (+1 more)'; } }
      log(state, `🗼 ${p.name} builds lighthouse stage ${p.light}.${extra}`, { kind: 'build', pid });
      return ok();
    }
    if (what === 'swift') {
      if (!state.options.fleets) return err('Not in this game');
      if (p.swift) return err('Already fitted');
      if (!hasRes(p.res, COST.swift)) return err('Not enough resources');
      payRes(state, p, COST.swift); p.swift = true;
      log(state, `${p.name} fits Swift Sails: two ship moves per turn.`, { kind: 'build', pid });
      return ok();
    }
    if (what === 'caravan') {
      if (!state.options.caravans) return err('Not in this game');
      if (!hasRes(p.res, COST.caravan)) return err('Not enough resources');
      if (!caravanTargets(state).includes(at)) return err('Caravans extend from the oasis or the end of the line');
      payRes(state, p, COST.caravan);
      state.camels.push(at); state.camelBy.push(pid);
      log(state, `${p.name} sends a caravan.`, { kind: 'build', pid, e: at, camel: true });
      coin(state, p, 1);
      const paid = new Set([pid]);
      for (const v of state.board.edges[at].v) { const b = state.buildings[v]; if (b && !paid.has(b.owner)) { paid.add(b.owner); coin(state, state.players[b.owner], 1, 'from a passing caravan'); } }
      updateCaravanMaster(state);
      return ok();
    }
    if (what === 'coinbuy') {
      if (!state.options.caravans || !RES.includes(at)) return err('Bad pick');
      if (state.coinBuys >= 2) return err('Two coin purchases per turn');
      if (p.coins < COIN_PRICE) return err(`Needs ${COIN_PRICE} coins`);
      if (state.bank[at] < 1) return err('The bank is out');
      p.coins -= COIN_PRICE; p.res[at]++; state.bank[at]--; state.coinBuys++;
      log(state, `${p.name} spends ${COIN_PRICE} coins on 1 ${at}.`, { kind: 'trade', pid });
      updatePurse(state);
      return ok();
    }
    if (what === 'warden') {
      if (!state.options.wardens) return err('Not in this game');
      if (!p.wardensLeft) return err('No knights left');
      let rank = isTK(state) && p.freeKnight ? p.freeKnight : 1;
      // a free knight comes in at the best rank you still have room for
      while (isTK(state) && rank > 1 && knightCount(state, pid, rank) >= 2) rank--;
      if (isTK(state) && knightCount(state, pid, rank) >= 2) return err(`You already have 2 ${KNIGHT_NAMES[rank].toLowerCase()}s`);
      const kc = costOf(state, pid, 'warden');
      if (!hasRes(p.res, kc)) return err('Not enough resources');
      if (!legalWardenSpots(state, pid).includes(at)) return err('Knights go on an empty corner by your road');
      payRes(state, p, kc); p.freeKnight = 0;
      state.wardens[at] = { owner: pid, rank, active: false, used: null, promoted: state.turn };
      p.wardensLeft--;
      log(state, isTK(state) ? `${p.name} recruits a ${KNIGHT_NAMES[rank].toLowerCase()}.` : `${p.name} recruits a warden.`, { kind: 'build', pid, v: at, warden: true });
      updateLongestRoad(state);
      return ok();
    }
    if (what === 'promote' || what === 'rally') {
      const w = state.wardens && state.wardens[at];
      if (!w || w.owner !== pid) return err('Pick one of your wardens');
      const c = costOf(state, pid, what);
      if (!hasRes(p.res, c)) return err('Not enough resources');
      if (what === 'rally') {
        if (w.active) return err('Already active');
        payRes(state, p, c); w.active = true; w.actTurn = state.turn;
        log(state, `${p.name} rallies a warden.`, { kind: 'build', pid, v: at, warden: true, quiet: true });
      } else {
        if (w.rank >= wardenMaxRank(state, pid)) return err(w.rank >= 3 ? 'Already top rank' : 'Rank 3 needs Guard Hall level 3');
        if (w.promoted === state.turn) return err('One promotion per knight per turn');
        if (isTK(state) && knightCount(state, pid, w.rank + 1) >= 2) return err(`You already have 2 ${KNIGHT_NAMES[w.rank + 1].toLowerCase()}s`);
        payRes(state, p, c); w.rank++; w.promoted = state.turn; if (p.freePromote) p.freePromote--;
        log(state, `${p.name} promotes a warden to rank ${w.rank}.`, { kind: 'build', pid, v: at, warden: true });
      }
      return ok();
    }
    if (what === 'wall') {
      if (!legalWalls(state, pid).includes(at)) return err('Walls go around your own towns (3 at most)');
      const wc = costOf(state, pid, 'wall');
      if (!hasRes(p.res, wc)) return err('Not enough resources');
      payRes(state, p, wc); p.freeWall = false;
      state.buildings[at].wall = true;
      log(state, `${p.name} builds a palisade (hand limit ${handLimit(state, pid)}).`, { kind: 'build', pid, v: at });
      return ok();
    }
    if (what === 'hall') {
      const H = HALLS[at];
      if (!state.options.wardens || !H) return err('Not in this game');
      const lvl = p.halls[at];
      if (isTK(state)) {
        if (lvl >= 5) return err('Already at the top');
        if (!Object.values(state.buildings).some(b => b.owner === pid && b.type === 'town')) return err('You need a town first');
        const wk = HALL_WARE[at], cost = Math.max(0, lvl + 1 - (p.hoist === state.turn ? 1 : 0));
        if ((p.wares[wk] || 0) < cost) return err(`Needs ${cost} ${WARES[wk].name.toLowerCase()}`);
        p.wares[wk] -= cost; if (p.hoist === state.turn) p.hoist = null;
        p.halls[at] = lvl + 1;
        const extra = (lvl + 1 === 3 ? ` and unlocks the ${TK[at].ability}` : '') + placeMetro(state, pid, at);
        log(state, `${p.name} builds the ${TK[at].levels[lvl]} (${TK[at].name} ${lvl + 1})${extra}.`, { kind: 'hall', pid });
        return ok();
      }
      if (lvl >= 4) return err('Already at the top');
      if (!Object.values(state.buildings).some(b => b.owner === pid && b.type === 'town')) return err('You need a town first');
      const wk = HALL_WARE[at];
      if ((p.wares[wk] || 0) < lvl + 1) return err(`Needs ${lvl + 1} ${WARES[wk].name.toLowerCase()}`);
      p.wares[wk] -= lvl + 1;
      p.halls[at] = lvl + 1;
      let extra = '';
      if (lvl + 1 === 3 && at === 'scholar' && state.deck.length) { p.dev.push({ type: state.deck.pop(), turn: state.turn }); extra = ' and draws a fortune card'; }
      if (lvl + 1 === 4 && state.hallCharter[at] === null) { state.hallCharter[at] = pid; extra = ` and wins the ${H.name.split(' ')[0]} Charter (+2 points)`; }
      log(state, `${p.name} raises the ${H.name} to level ${lvl + 1}${extra}.`, { kind: 'hall', pid });
      return ok();
    }
    return err('Unknown build');
  },
  playCard(state, pid, { card, res, res2 }) {
    if (!isTurn(state, pid)) return err('Not your turn');
    if (!['roll', 'main'].includes(state.phase)) return err('Not now');
    if (state.devPlayed) return err('One fortune card per turn');
    const p = state.players[pid];
    const idx = p.dev.findIndex(d => d.type === card && d.turn < state.turn);
    if (idx < 0) return err(p.dev.some(d => d.type === card) ? 'Can\'t play a card the turn you buy it' : 'You don\'t have that card');
    if (card === 'landmark') return err('Landmarks stay hidden');
    if (card !== 'militia' && state.phase === 'roll') return err('Roll first');
    if (card === 'windfall') {
      if (!RES.includes(res) || !RES.includes(res2)) return err('Pick two resources');
      const need = emptyRes(); need[res]++; need[res2]++;
      if (!RES.every(k => state.bank[k] >= need[k])) return err('The bank is out of that');
    }
    if (card === 'monopoly' && !RES.includes(res)) return err('Pick a resource');
    if (card === 'roadwork' && p.roadsLeft === 0 && !p.shipsLeft) return err('No roads left');
    p.dev.splice(idx, 1);
    state.devPlayed = true;
    const name = DEV_INFO[card].name;
    if (card === 'militia') {
      p.knights++;
      log(state, `${p.name} plays ${name}.`, { kind: 'card', pid, card });
      updateLargestArmy(state, pid);
      state.returnPhase = state.phase;
      state.phase = 'bandit';
    } else if (card === 'roadwork') {
      log(state, `${p.name} plays ${name}.`, { kind: 'card', pid, card });
      state.roadBuilding = Math.min(2, p.roadsLeft + p.shipsLeft);
      state.phase = 'roadwork';
      if (!legalRoads(state, pid).length && !legalShips(state, pid).length) { state.phase = 'main'; state.roadBuilding = 0; }
    } else if (card === 'windfall') {
      p.res[res]++; state.bank[res]--; p.res[res2]++; state.bank[res2]--;
      log(state, `${p.name} plays ${name} for ${res} and ${res2}.`, { kind: 'card', pid, card });
    } else if (card === 'monopoly') {
      let total = 0;
      for (const q of state.players) if (q.id !== pid) { total += q.res[res]; p.res[res] += q.res[res]; q.res[res] = 0; }
      log(state, `${p.name} plays ${name} on ${res} and collects ${total}.`, { kind: 'card', pid, card });
    }
    return ok();
  },
  endRoadwork(state, pid) {
    if (state.phase !== 'roadwork' || !isTurn(state, pid)) return err('Not now');
    state.phase = 'main'; state.roadBuilding = 0;
    return ok();
  },
  bankTrade(state, pid, { give, get }) {
    if (state.phase !== 'main' || !isTurn(state, pid)) return err('Not now');
    const tk = isTK(state);
    const okK = k => RES.includes(k) || (tk && WK.includes(k));
    if (!okK(give) || !okK(get) || give === get) return err('Bad trade');
    const p = state.players[pid];
    const ratio = bankRatio(state, pid, give);
    const have = k => RES.includes(k) ? p.res[k] : p.wares[k] || 0;
    if (have(give) < ratio) return err(`Need ${ratio} ${give}`);
    if (RES.includes(get) && state.bank[get] < 1) return err('Bank is out');
    if (RES.includes(give)) { p.res[give] -= ratio; state.bank[give] += ratio; } else p.wares[give] -= ratio;
    if (RES.includes(get)) { p.res[get]++; state.bank[get]--; } else p.wares[get]++;
    log(state, `${p.name} trades ${ratio} ${give} with the bank for 1 ${get}.`, { kind: 'trade' });
    return ok();
  },
  offerTrade(state, pid, { give, get, to }) {
    if (state.phase !== 'main' || !isTurn(state, pid)) return err('Not now');
    const p = state.players[pid];
    give = give || {}; get = get || {};
    if (!sumAll(state, give) && !sumAll(state, get)) return err('Pick what to give or get');
    if (tradeKeys(state).some(k => (give[k] || 0) < 0 || (get[k] || 0) < 0)) return err('Bad trade');
    if (!hasAll(state, p, give)) return err('You don\'t have those');
    { const cg = cleanAll(state, give), ct = cleanAll(state, get); if (tradeKeys(state).some(k => cg[k] && ct[k])) return err('Can\'t trade a card for itself'); if (!sumAll(state, cg) && !sumAll(state, ct)) return err('Pick what to give or get'); }
    state.offer = { id: ++state.offerSeq, from: pid, give: cleanAll(state, give), get: cleanAll(state, get), to: Array.isArray(to) && to.length ? to : null, responses: {}, at: Date.now() };
    log(state, `${p.name} offers ${fmtAll(state, give)} for ${fmtAll(state, get)}.`, { kind: 'offer' });
    return ok();
  },
  respondTrade(state, pid, { id, accept, give, get }) {
    const o = state.offer;
    if (!o || o.id !== id || pid === o.from) return err('No such offer');
    if (o.to && !o.to.includes(pid)) return err('Not offered to you');
    if (!accept) { o.responses[pid] = { a: 'no' }; return ok(); }
    // terms are from the offerer's side: what they give / what they get
    const t = { give: cleanAll(state, give || o.give), get: cleanAll(state, get || o.get) };
    if (!sumAll(state, t.give) || !sumAll(state, t.get)) return err('Fill in both sides of the trade');
    if (tradeKeys(state).some(k => t.give[k] && t.get[k])) return err('Can\'t trade a card for itself');
    if (!hasAll(state, state.players[pid], t.get)) return err('You don\'t have those');
    const counter = JSON.stringify(t) !== JSON.stringify({ give: cleanAll(state, o.give), get: cleanAll(state, o.get) });
    o.responses[pid] = { a: 'yes', give: t.give, get: t.get, counter };
    return ok();
  },
  confirmTrade(state, pid, { id, with: w }) {
    const o = state.offer;
    if (!o || o.id !== id || pid !== o.from) return err('No such offer');
    const r = o.responses[w];
    if (!r || r.a !== 'yes') return err('They haven\'t accepted');
    const p = state.players[pid], q = state.players[w];
    if (!hasAll(state, p, r.give) || !hasAll(state, q, r.get)) { o.responses[w] = { a: 'no' }; return err('Someone no longer has the cards'); }
    for (const k of tradeKeys(state)) {
      const box = x => RES.includes(k) ? x.res : x.wares;
      box(p)[k] += (r.get[k] || 0) - (r.give[k] || 0);
      box(q)[k] += (r.give[k] || 0) - (r.get[k] || 0);
    }
    log(state, `${p.name} trades ${fmtAll(state, r.give)} to ${q.name} for ${fmtAll(state, r.get)}.`, { kind: 'trade', from: pid, to: w });
    state.offer = null;
    return ok();
  },
  cancelTrade(state, pid) {
    if (!state.offer || state.offer.from !== pid) return err('No offer');
    state.offer = null;
    return ok();
  },
  endTurn(state, pid) {
    if (state.phase === 'extra') {
      if (state.extra.queue[0] !== pid) return err('Not your build');
      state.extra.queue.shift();
      if (!state.extra.queue.length) { state.extra = null; nextTurn(state); }
      return ok();
    }
    if (state.phase !== 'main' || !isTurn(state, pid)) return err('Not now');
    if (state.players[pid].trim) return err('Discard down to 4 progress cards first');
    state.offer = null;
    if (state.options.extraBuild) {
      const n = state.players.length;
      const i = state.turnOrder.indexOf(pid);
      const queue = [];
      for (let k = 1; k < n; k++) queue.push(state.turnOrder[(i + k) % n]);
      state.phase = 'extra'; state.extra = { queue };
      log(state, `Extra build phase.`, { kind: 'quiet' });
      return ok();
    }
    nextTurn(state);
    return ok();
  },
};

function finishSetupStep(state) {
  state.setup.idx++;
  state.setup.step = 'village'; state.setup.lastVertex = null;
  if (state.setup.idx >= state.setup.order.length) {
    state.phase = 'roll';
    state.current = state.turnOrder[0];
    state.turn = 1;
    log(state, `Setup complete. ${state.players[state.current].name} rolls first.`);
  } else state.current = state.setup.order[state.setup.idx];
  updateLongestRoad(state);
  return ok();
}
function nextTurn(state) {
  const i = state.turnOrder.indexOf(state.current);
  state.current = state.turnOrder[(i + 1) % state.turnOrder.length];
  state.turn++;
  state.phase = 'roll'; state.rolled = false; state.devPlayed = false; state.dice = null; state.offer = null;
  state.shipMoved = false; state.coinBuys = 0; state.stormed = false; state.fleet = null;
  for (const q of state.players) { q.freePromote = 0; }
  state.botTurn = {};
  log(state, `${state.players[state.current].name}'s turn.`, { kind: 'turn', pid: state.current });
}

function buildRoad(state, pid, edge, free) {
  const p = state.players[pid];
  if (free) {
    if (state.phase !== 'roadwork' || !isTurn(state, pid)) return err('Not now');
  }
  if (!p.roadsLeft) return err('No roads left');
  const rc = edgeCost(state, edge), bridge = rc !== COST.road;
  if (!free && !hasRes(p.res, rc)) return err(bridge ? 'A bridge needs 2 brick and 1 timber' : 'Not enough resources');
  if (!canRoad(state, pid, edge)) return err('Road must connect to your network');
  if (!free) payRes(state, p, rc);
  state.roads[edge] = pid; p.roadsLeft--;
  log(state, `${p.name} builds a ${bridge ? 'bridge' : 'road'}.`, { kind: 'build', pid, e: edge });
  if (bridge) coin(state, p, 1, 'for the bridge');
  rescueCheck(state, pid, state.board.edges[edge].v);
  reveal(state, pid, edge);
  updateLongestRoad(state);
  if (free) {
    state.roadBuilding--;
    if (state.roadBuilding <= 0 || (!p.roadsLeft && !p.shipsLeft)) { state.phase = 'main'; state.roadBuilding = 0; }
  }
  return ok();
}

function buildShip(state, pid, edge, free) {
  const p = state.players[pid];
  if (free && (state.phase !== 'roadwork' || !isTurn(state, pid))) return err('Not now');
  if (!p.shipsLeft) return err('No ships left');
  if (!free && !hasRes(p.res, COST.ship)) return err('Not enough resources');
  if (!canShip(state, pid, edge)) return err('Ships must sail from your village or another ship');
  if (!free) payRes(state, p, COST.ship);
  state.ships[edge] = pid; p.shipsLeft--;
  (state.shipBuilt || (state.shipBuilt = {}))[edge] = state.turn;
  log(state, `${p.name} launches a ship.`, { kind: 'build', pid, e: edge, ship: true });
  reveal(state, pid, edge);
  rescueCheck(state, pid, state.board.edges[edge].v);
  updateLongestRoad(state);
  if (free) {
    state.roadBuilding--;
    if (state.roadBuilding <= 0) { state.phase = 'main'; state.roadBuilding = 0; }
  }
  return ok();
}
// Building next to the Mist lifts it.
function reveal(state, pid, edge) {
  if (!state.options.voyages) return;
  const B = state.board;
  const p = state.players[pid];
  for (const v of B.edges[edge].v) for (const h of B.vertices[v].hexes) {
    const hx = B.hexes[h];
    if (hx.terrain !== 'fog') continue;
    const d = state.fogPool.pop() || { terrain: 'sea', token: null };
    hx.terrain = d.terrain; hx.token = d.token;
    state.boardVer++;
    const r = TERRAIN[d.terrain].res;
    let bonus = '';
    if (r && state.bank[r] > 0) { p.res[r]++; state.bank[r]--; bonus = ` and finds 1 ${r}`; }
    log(state, d.terrain === 'sea' ? `${p.name} sails into the Mist: open sea.` : `${p.name} discovers ${TERRAIN[d.terrain].name} in the Mist${bonus}!`, { kind: 'discover', pid, hex: h });
    if (state.options.fleets) {
      p.lifted = (p.lifted || 0) + 1;
      if (state.cartographer === null && p.lifted >= 3) { state.cartographer = pid; log(state, `🧭 ${p.name} becomes the Cartographer (+2 points)!`, { kind: 'bonus', pid }); }
      if (d.treasure) {
        if (state.phase === 'main' && !state.goldPick) {
          const n = Math.min(2, sumRes(state.bank));
          if (n > 0) { state.goldPick = { [pid]: n }; state.phase = 'gold'; }
          log(state, `💰 ${p.name} finds a sunken treasure: pick 2 resources!`, { kind: 'bonus', pid });
        } else {
          const got = [];
          for (let i = 0; i < 2; i++) { const pool = RES.filter(k => state.bank[k] > 0); if (!pool.length) break; const k = pool[Math.floor(rand(state) * pool.length)]; p.res[k]++; state.bank[k]--; got.push(k); }
          log(state, `💰 ${p.name} finds a sunken treasure: ${got.join(' and ') || 'empty'}!`, { kind: 'bonus', pid });
        }
      }
    }
  }
}
function charter(state, pid, v) {
  if (!state.options.voyages) return;
  const p = state.players[pid];
  for (const h of state.board.vertices[v].hexes) {
    const hx = state.board.hexes[h];
    if (!isLand(hx.terrain) || hx.island <= 0 || p.charters.includes(hx.island)) continue;
    p.charters.push(hx.island);
    log(state, `${p.name} earns an Explorer's Charter (+2 points) for settling a new isle!`, { kind: 'bonus' });
  }
}
function clean(r) { const o = {}; if (r) for (const k of RES) if (r[k] > 0) o[k] = r[k] | 0; return o; }
export function fmt(r) { return RES.filter(k => r[k]).map(k => `${r[k]} ${k}`).join(' + ') || 'nothing'; }

// What a given player is allowed to see.
export function viewFor(state, pid) {
  const v = JSON.parse(JSON.stringify(state));
  delete v.rng; delete v.seed;
  v.deckCount = v.deck.length; delete v.deck;
  if (v.prog) { v.progLeft = { market: v.prog.market.length, guard: v.prog.guard.length, scholar: v.prog.scholar.length }; delete v.prog; }
  v.fogLeft = (v.fogPool || []).length; delete v.fogPool;
  v.players.forEach(p => {
    p.resCount = handSize(state, p);
    p.devCount = p.dev.length;
    p.vp = visibleVP(state, p.id);
    if (p.prog) { p.progCount = p.prog.length; p.wareCount = Object.values(p.wares || {}).reduce((a, b) => a + b, 0); }
    const peek = state.pick && state.pick.kind === 'hand' && state.pick.pid === pid && state.pick.target === p.id;
    if (p.id !== pid && state.phase !== 'over' && !peek) { p.res = null; p.dev = null; if (p.prog) { p.prog = null; p.wares = null; } }
    else if (peek) p.dev = null;
    else p.vpTotal = totalVP(state, p.id);
  });
  if (state.phase === 'over') v.players.forEach(p => { p.vpTotal = totalVP(state, p.id); });
  v.log = v.log.map(e => {
    const o = { ...e };
    if (e.secret && !(e.from === pid || e.to === pid)) delete o.secret;
    if (e.secretCard && e.pid !== pid) delete o.secretCard;
    return o;
  });
  v.me = pid;
  return v;
}
