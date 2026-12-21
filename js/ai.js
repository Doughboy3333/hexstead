// Computer opponents. needsBotAction(state) returns [pid, action] for the next bot move.
import { RES, TERRAIN, PIPS, isLand } from './board.js';
import {
  COST, sumRes, harborRatios, legalVillages, legalRoads, legalTowns, legalShips, canRoad, canShip, vertexFree,
  stealTargets, banditAllowed, totalVP, visibleVP,
  LIGHT_STAGES, stormable,
  edgeCost, caravanTargets, COIN_PRICE, CARAVAN_MAX,
  HALLS, RAID_LEN, legalWardenSpots, myWardens, defenseOf, raidStrength, chaseTargets, wardenMaxRank, costOf, HALL_WARE, legalWalls,
  isTK, PROG, progTargets, sumAll, hasAll, knightCount, robberLocked, handSize, bankRatio, TK,
} from './engine.js';

const TIER = { easy: 1, medium: 2, hard: 3 };
const has = (r, c) => RES.every(k => (r[k] || 0) >= (c[k] || 0));
const missing = (r, c) => { const m = {}; for (const k of RES) { const d = (c[k] || 0) - (r[k] || 0); if (d > 0) m[k] = d; } return m; };
const rnd = () => Math.random();
const pick = arr => arr[Math.floor(rnd() * arr.length)];
const rtCost = (state, rt) => rt.kind === 'road' ? edgeCost(state, rt.edge) : COST[rt.kind];
const tierOf = (state, pid) => TIER[state.players[pid].difficulty] || 2;

function production(state, pid) {
  const prod = { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 };
  for (const [v, b] of Object.entries(state.buildings)) {
    if (b.owner !== pid) continue;
    for (const h of state.board.vertices[v].hexes) {
      const hx = state.board.hexes[h];
      if (hx.id === state.bandit) continue;
      const m = b.type === 'town' ? 2 : 1;
      if (hx.terrain === 'gold') for (const r of RES) prod[r] += PIPS(hx.token) * m / 5;
      else { const r = TERRAIN[hx.terrain].res; if (r) prod[r] += PIPS(hx.token) * m; }
    }
  }
  return prod;
}

function vertexScore(state, pid, v, tier) {
  const vert = state.board.vertices[v];
  const prod = production(state, pid);
  const p = state.players[pid];
  let s = 0;
  const kinds = new Set();
  for (const h of vert.hexes) {
    const hx = state.board.hexes[h];
    if (hx.terrain === 'fog') { s += tier >= 2 ? 2.5 : 1; continue; }
    if (!isLand(hx.terrain)) continue;
    if (state.options.voyages && hx.island > 0 && !p.charters.includes(hx.island)) s += tier >= 2 ? 3.5 : 1.5;
    let pips = PIPS(hx.token);
    if (hx.id === state.bandit) pips *= 0.5;
    if (hx.terrain === 'gold') { s += pips * 1.25; continue; }
    const r = TERRAIN[hx.terrain].res;
    if (!r) continue;
    let w = 1;
    if (tier >= 2) {
      if (prod[r] === 0) w += 0.35;
      if (r === 'ore' || r === 'grain') w += 0.12;
      if (kinds.has(r)) w -= 0.15;
    }
    if (tier >= 3 && prod[r] > 8) w -= 0.15;
    s += pips * w;
    kinds.add(r);
  }
  if (state.castaways && state.castaways.includes(v)) s += tier >= 2 ? 6 : 3;
  if (state.options.isles) {
    if (state.hamlets.some(h => h.v === v || state.board.vertices[h.v].adj.includes(v))) s += tier >= 2 ? 3 : 1;
    if (state.forts.some(f => state.board.vertices[f.v].adj.includes(v))) s += tier >= 2 ? 2.5 : 1;
  }
  if (vert.harbor && tier >= 2) {
    if (vert.harbor === 'any') s += 1.2;
    else s += prod[vert.harbor] >= 5 ? 2.5 : 0.6;
  }
  return s;
}

// Best next road/ship toward the most valuable open village spot.
// Searches (corner, mode) states: roads stay on land, ships stay on water, and they only switch at your own building.
function routeTowardBest(state, pid, tier) {
  const B = state.board;
  const voy = state.options.voyages;
  const p = state.players[pid];
  const modes = voy ? ['road', 'ship'] : ['road'];
  const ownB = v => state.buildings[v] && state.buildings[v].owner === pid;
  const okEdge = (e, m) => {
    if (state.roads[e] !== undefined || (state.ships && state.ships[e] !== undefined)) return false;
    const hs = B.edges[e].hexes;
    if (m === 'road') return hs.some(h => isLand(B.hexes[h].terrain));
    return hs.some(h => B.hexes[h].terrain === 'sea') && !hs.includes(state.raider);
  };
  const key = (v, m) => v * 2 + (m === 'ship' ? 1 : 0);
  const dist = new Map(), first = new Map();
  const q = [];
  const push = (v, m, d, f) => { const k = key(v, m); if (dist.has(k)) return; dist.set(k, d); first.set(k, f); q.push([v, m]); };
  for (const [v, b] of Object.entries(state.buildings)) if (b.owner === pid) for (const m of modes) push(+v, m, 0, null);
  for (const [e, o] of Object.entries(state.roads)) if (o === pid) for (const v of B.edges[e].v) if (!state.buildings[v] || ownB(v)) push(v, 'road', 0, null);
  for (const [e, o] of Object.entries(state.ships || {})) if (o === pid) for (const v of B.edges[e].v) if (!state.buildings[v] || ownB(v)) push(v, 'ship', 0, null);
  let best = null, bestScore = -1;
  const maxD = voy ? 8 : 4;
  while (q.length) {
    const [v, m] = q.shift();
    const k = key(v, m), d = dist.get(k);
    if (d > 0 && vertexFree(state, v) && B.vertices[v].hexes.some(h => isLand(B.hexes[h].terrain))) {
      const sc = vertexScore(state, pid, v, tier) / (1 + (voy ? 0.35 : 0.55) * (d - 1));
      if (sc > bestScore) { bestScore = sc; best = first.get(k); best = { f: first.get(k), target: v }; }
    }
    if (d >= maxD) continue;
    if (d > 0 && state.buildings[v] && !ownB(v)) continue;
    if (m === 'road' && !p.roadsLeft) continue;
    if (m === 'ship' && !p.shipsLeft) continue;
    for (const e of B.vertices[v].edges) {
      if (!okEdge(e, m)) continue;
      const ed = B.edges[e];
      const w = ed.v[0] === v ? ed.v[1] : ed.v[0];
      if (state.buildings[w] && !ownB(w)) continue;
      push(w, m, d + 1, d === 0 ? { edge: e, kind: m } : first.get(k));
    }
  }
  if (best && best.f) {
    const { edge, kind } = best.f;
    if ((kind === 'road' && canRoad(state, pid, edge)) || (kind === 'ship' && canShip(state, pid, edge))) return { edge, kind, target: best.target, score: bestScore };
  }
  const roads = p.roadsLeft ? legalRoads(state, pid) : [];
  if (roads.length) return { edge: pick(roads), kind: 'road', score: 0 };
  const ships = p.shipsLeft ? legalShips(state, pid) : [];
  if (ships.length) return { edge: pick(ships), kind: 'ship', score: 0 };
  return null;
}

function goal(state, pid) {
  const p = state.players[pid];
  const tier = tierOf(state, pid);
  const spots = legalVillages(state, pid, false);
  if (p.townsLeft && legalTowns(state, pid).length) {
    const tm = sumRes(missing(p.res, COST.town));
    const vm = sumRes(missing(p.res, COST.village));
    if (!spots.length || !p.villagesLeft || tm <= vm) return 'town';
  }
  const rt = routeTowardBest(state, pid, tier);
  if (spots.length && p.villagesLeft) {
    if (state.options.voyages && rt && rt.kind === 'ship' && rt.target !== undefined && tier >= 2) {
      const bestSpot = Math.max(...spots.map(v => vertexScore(state, pid, v, tier)));
      if (rt.score > bestSpot * 1.1) return 'ship';
    }
    return 'village';
  }
  if (rt && rt.target !== undefined && p.villagesLeft) return rt.kind;
  if (state.deck.length && !isTK(state)) return 'card';
  if (rt) return rt.kind;
  return null;
}
function surplus(p, g) {
  const need = g ? COST[g] : {};
  const s = {};
  for (const k of RES) s[k] = Math.max(0, p.res[k] - (need[k] || 0));
  return s;
}
function neededList(p, g, n) {
  const need = g ? missing(p.res, COST[g]) : {};
  const out = [];
  for (const k of RES) for (let i = 0; i < (need[k] || 0); i++) out.push(k);
  const fill = ['ore', 'grain', 'wool', 'clay', 'timber'];
  while (out.length < n) out.push(fill[out.length % 5]);
  return out.slice(0, n);
}

function decideDiscard(state, pid) {
  const p = state.players[pid];
  let n = state.discard[pid];
  const g = goal(state, pid);
  const need = g ? COST[g] : {};
  const res = { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 };
  const left = { ...p.res };
  const WKS = isTK(state) ? ['yarn', 'parchment', 'steel'] : [];
  for (const k of WKS) { left[k] = p.wares[k] || 0; res[k] = 0; }
  while (n > 0) {
    let bestK = null, bestV = -Infinity;
    for (const k of [...RES, ...WKS]) {
      if (left[k] <= 0) continue;
      const v = WKS.includes(k) ? left[k] - 2.5 : left[k] - (need[k] || 0) * 1.5;
      if (v > bestV) { bestV = v; bestK = k; }
    }
    left[bestK]--; res[bestK]++; n--;
  }
  return { type: 'discard', res };
}
function decideGold(state, pid) {
  const p = state.players[pid];
  const n = Math.min(state.goldPick[pid], sumRes(state.bank));
  const res = { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 };
  const want = neededList(p, goal(state, pid), n + 5);
  let i = 0;
  while (sumRes(res) < n && i < 60) {
    const k = want[i % want.length];
    if (state.bank[k] - res[k] > 0) res[k]++;
    else { const alt = RES.find(r => state.bank[r] - res[r] > 0); if (alt) res[alt]++; }
    i++;
  }
  return { type: 'pickGold', res };
}

function decideBandit(state, pid) {
  const tier = tierOf(state, pid);
  let best = null, bestS = -Infinity;
  const hexes = state.board.hexes.filter(h => isLand(h.terrain) || h.terrain === 'sea');
  const allowed = hexes.filter(h => banditAllowed(state, pid, h.id));
  const candidates = allowed.length ? allowed : state.board.hexes.filter(h => isLand(h.terrain) && h.id !== state.bandit);
  const leader = state.players.filter(q => q.id !== pid).sort((a, b) => visibleVP(state, b.id) - visibleVP(state, a.id))[0];
  for (const h of candidates) {
    let s = tier === 1 ? rnd() * 3 : 0;
    if (h.terrain === 'sea') {
      const owners = stealTargets(state, pid, h.id);
      s += owners.length ? 2 + rnd() : -5;
      if (Object.entries(state.ships || {}).some(([e, o]) => o === pid && state.board.edges[e].hexes.includes(h.id))) s -= 6;
    } else for (const v of h.vertices) {
      const b = state.buildings[v];
      if (!b) continue;
      const m = b.type === 'town' ? 2 : 1;
      if (b.owner === pid) s -= 10 * m;
      else {
        let w = 1;
        if (tier >= 3 && leader && b.owner === leader.id) w = 1.8;
        s += PIPS(h.token) * m * w;
        if (sumRes(state.players[b.owner].res) > 0) s += 0.5;
      }
    }
    if (s > bestS) { bestS = s; best = h.id; }
  }
  const targets = stealTargets(state, pid, best);
  let target;
  if (targets.length) {
    if (tier >= 3) target = targets.sort((a, b) => visibleVP(state, b) - visibleVP(state, a))[0];
    else target = targets.sort((a, b) => sumRes(state.players[b].res) - sumRes(state.players[a].res))[0];
    if (tier === 1 && rnd() < 0.5) target = pick(targets);
  }
  return { type: 'moveBandit', hex: best, target };
}

function decideSetup(state, pid) {
  const tier = tierOf(state, pid);
  if (state.setup.step === 'village') {
    const spots = legalVillages(state, pid, true);
    const scored = spots.map(v => ({ v, s: vertexScore(state, pid, v, tier) + (tier === 1 ? rnd() * 2.5 : rnd() * 0.3) }));
    scored.sort((a, b) => b.s - a.s);
    return { type: 'placeVillage', vertex: scored[0].v };
  }
  const roads = legalRoads(state, pid, state.setup.lastVertex);
  if (!roads.length && state.options.voyages) {
    const ships = legalShips(state, pid).filter(e => state.board.edges[e].v.includes(state.setup.lastVertex));
    if (ships.length) return { type: 'placeShip', edge: ships[0] };
  }
  let best = roads[0], bs = -1;
  for (const e of roads) {
    const ed = state.board.edges[e];
    const w = ed.v[0] === state.setup.lastVertex ? ed.v[1] : ed.v[0];
    let s = rnd() * 0.5;
    for (const x of state.board.vertices[w].adj) if (x !== state.setup.lastVertex && vertexFree(state, x)) s = Math.max(s, vertexScore(state, pid, x, tier));
    if (s > bs) { bs = s; best = e; }
  }
  return { type: 'placeRoad', edge: best };
}

// Respond to someone else's offer. Terms are from the offerer's side.
function respondToOffer(state, pid) {
  const o = state.offer;
  const p = state.players[pid];
  const tier = tierOf(state, pid);
  const no = { type: 'respondTrade', id: o.id, accept: false };
  const fromVP = totalVP(state, o.from);
  if (tier >= 2 && fromVP >= state.options.vpToWin - (tier >= 3 ? 3 : 2)) return no;
  if (isTK(state) && ['yarn', 'parchment', 'steel'].some(k => o.give[k] || o.get[k])) {
    // commodity deals: take them when we can pay and the count is fair
    if (!sumAll(state, o.give) || !sumAll(state, o.get) || !hasAll(state, p, o.get)) return no;
    const fair = sumAll(state, o.give) >= sumAll(state, o.get);
    return fair && rnd() < (tier === 1 ? 0.7 : 0.55) ? { type: 'respondTrade', id: o.id, accept: true } : no;
  }
  const g = goal(state, pid);
  const need = g ? missing(p.res, COST[g]) : {};
  const sur = surplus(p, g);
  let give = { ...o.give }, get = { ...o.get };
  if (!sumRes(give) && sumRes(get)) {
    // "I need X, what do you want for it?"
    if (!has(p.res, get) || !RES.every(k => (get[k] || 0) <= sur[k] + (tier === 1 ? 1 : 0))) return no;
    const want = RES.filter(k => need[k] && !get[k]).sort((a, b) => need[b] - need[a])[0] || RES.filter(k => !get[k]).sort((a, b) => p.res[a] - p.res[b])[0];
    give = { [want]: sumRes(get) + (tier >= 3 && rnd() < 0.4 ? 1 : 0) };
    return { type: 'respondTrade', id: o.id, accept: true, give, get };
  }
  if (sumRes(give) && !sumRes(get)) {
    // "I'm offering X, make me an offer"
    const helps = RES.some(k => give[k] && need[k]);
    if (!helps && rnd() < 0.7) return no;
    const pay = RES.filter(k => sur[k] > 0 && !give[k]).sort((a, b) => sur[b] - sur[a])[0];
    if (!pay) return no;
    get = { [pay]: Math.max(1, Math.min(sur[pay], sumRes(give) - (tier >= 3 ? 1 : 0))) };
    return { type: 'respondTrade', id: o.id, accept: true, give, get };
  }
  if (!has(p.res, get)) return no;
  const giveN = sumRes(get), getN = sumRes(give);
  const helps = RES.some(k => (give[k] || 0) > 0 && (need[k] || 0) > 0);
  const cheap = RES.every(k => (get[k] || 0) <= sur[k]);
  if (tier === 1) return { ...no, accept: (helps || rnd() < 0.3) && rnd() < 0.8 };
  let accept = helps && cheap && getN >= giveN;
  if (tier === 2 && helps && cheap && getN >= giveN - 1 && rnd() < 0.5) accept = true;
  if (accept) return { type: 'respondTrade', id: o.id, accept: true };
  if (helps && !cheap && rnd() < 0.6) {
    const pay = RES.filter(k => sur[k] > 0 && !give[k]).sort((a, b) => sur[b] - sur[a])[0];
    if (pay) return { type: 'respondTrade', id: o.id, accept: true, give, get: { [pay]: 1 } };
  }
  return no;
}

export function needsBotAction(state) {
  if (state.phase === 'over') return null;
  const bots = state.players.filter(p => p.kind === 'bot');
  if (!bots.length) return null;
  if (state.phase === 'discard') {
    for (const b of bots) if (b.id in state.discard) return [b.id, decideDiscard(state, b.id)];
    return null;
  }
  if (state.phase === 'gold') {
    for (const b of bots) if (b.id in state.goldPick) return [b.id, decideGold(state, b.id)];
    return null;
  }
  if (state.offer) {
    for (const b of bots) {
      if (b.id === state.offer.from) continue;
      if (state.offer.to && !state.offer.to.includes(b.id)) continue;
      if (!(b.id in state.offer.responses)) return [b.id, respondToOffer(state, b.id)];
    }
  }
  const actor = state.phase === 'extra' ? state.extra.queue[0] : state.current;
  const p = state.players[actor];
  if (!p || p.kind !== 'bot') return null;
  return [actor, decideTurn(state, actor)];
}

function decideTurn(state, pid) {
  const p = state.players[pid];
  const tier = tierOf(state, pid);
  const memo = state.botTurn || (state.botTurn = {});
  if (state.phase === 'setup') return decideSetup(state, pid);
  if (state.phase === 'bandit') return decideBandit(state, pid);
  if (state.phase === 'roadwork') {
    const rt = routeTowardBest(state, pid, tier);
    if (!rt) return { type: 'endRoadwork' };
    return rt.kind === 'ship' ? { type: 'placeShip', edge: rt.edge } : { type: 'placeRoad', edge: rt.edge };
  }
  const onBandit = () => state.board.hexes[state.bandit].vertices.some(v => state.buildings[v] && state.buildings[v].owner === pid);
  if (state.phase === 'pick') return decidePick(state, pid);
  if (state.phase === 'roll') {
    if (isTK(state) && p.prog.some(c => c.type === 'diviner') && tier >= 2) {
      let best = null, bv = 0;
      for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) { if (a + b === 7) continue; const sum = a + b; let val = 0;
        for (const h of state.board.hexes) if (h.token === sum && h.id !== state.bandit) for (const v of h.vertices) { const bb = state.buildings[v]; if (bb) val += (bb.owner === pid ? 1 : -0.4) * (bb.type === 'town' ? 2 : 1); }
        val += b * 0.05; if (val > bv) { bv = val; best = [a, b]; } }
      if (best && bv >= 2) return { type: 'playProg', card: 'diviner', dice: best };
    }
    if (tier >= 2 && !state.devPlayed) {
      const k = p.dev.find(d => d.type === 'militia' && d.turn < state.turn);
      if (k && (onBandit() || (tier >= 3 && p.knights >= 2 && state.largestArmy !== pid))) return { type: 'playCard', card: 'militia' };
    }
    return { type: 'roll' };
  }
  if (state.phase === 'extra') return tryBuild(state, pid, tier, memo) || { type: 'endTurn' };
  if (state.phase !== 'main') return null;

  if (state.offer && state.offer.from === pid) {
    const o = state.offer;
    const g = goal(state, pid);
    const need = g ? missing(p.res, COST[g]) : {};
    const yes = Object.entries(o.responses).filter(([w, r]) => r && r.a === 'yes' && hasAll(state, p, r.give) && hasAll(state, state.players[+w], r.get));
    const good = yes.filter(([, r]) => sumRes(r.give) <= Math.max(sumRes(o.give), 1) + (tier === 1 ? 1 : 0) && RES.some(k => r.get[k] && (need[k] || tier === 1)));
    if (good.length) { good.sort((a, b) => sumRes(a[1].give) - sumRes(b[1].give)); return { type: 'confirmTrade', id: o.id, with: +good[0][0] }; }
    const eligible = state.players.filter(q => q.id !== pid && (!o.to || o.to.includes(q.id)));
    const allAnswered = eligible.every(q => q.id in o.responses);
    if (allAnswered || Date.now() - o.at > 20000) return { type: 'cancelTrade' };
    return null;
  }

  if (!state.devPlayed) {
    const playable = p.dev.filter(d => d.turn < state.turn).map(d => d.type);
    if (tier >= 2 || rnd() < 0.5) {
      const g = goal(state, pid);
      const need = g ? missing(p.res, COST[g]) : {};
      if (playable.includes('militia') && (onBandit() || (tier >= 3 && p.knights >= 1))) return { type: 'playCard', card: 'militia' };
      if (playable.includes('roadwork') && (p.roadsLeft + p.shipsLeft) >= 2 && legalVillages(state, pid, false).length === 0) {
        const rt = routeTowardBest(state, pid, tier);
        if (rt && rt.target !== undefined) return { type: 'playCard', card: 'roadwork' };
      }
      if (playable.includes('windfall') && sumRes(need) >= 1 && sumRes(need) <= 2) {
        const ks = neededList(p, g, 2);
        if (ks.every(k => state.bank[k] > 0) && (ks[0] !== ks[1] || state.bank[ks[0]] > 1)) return { type: 'playCard', card: 'windfall', res: ks[0], res2: ks[1] };
      }
      if (playable.includes('monopoly')) {
        let best = null, bc = 0;
        for (const k of RES) {
          const c = state.players.reduce((s, q) => s + (q.id === pid ? 0 : q.res[k]), 0) + (need[k] ? 1 : 0);
          if (c > bc) { bc = c; best = k; }
        }
        if (bc >= (tier >= 3 ? 4 : 3)) return { type: 'playCard', card: 'monopoly', res: best };
      }
      if (playable.includes('militia') && tier >= 3 && state.largestArmy !== pid) {
        const holder = state.largestArmy === null ? 2 : state.players[state.largestArmy].knights;
        if (p.knights + 1 > holder) return { type: 'playCard', card: 'militia' };
      }
    }
  }

  const pg = isTK(state) ? progMove(state, pid, tier, memo) : null;
  if (pg) return pg;
  const b = tryBuild(state, pid, tier, memo);
  if (b) return b;
  const wm = wardenMove(state, pid, tier, memo);
  if (wm) return wm;
  const cm = caravanMove(state, pid, tier, memo);
  if (cm) return cm;

  const g = goal(state, pid);
  if (g) {
    const need = missing(p.res, COST[g]);
    const sur = surplus(p, g);
    const ratios = harborRatios(state, pid);
    const nNeed = sumRes(need);
    memo.offers = memo.offers || 0;
    const maxOffers = tier === 3 ? 2 : 1;
    if (memo.offers < maxOffers && nNeed <= 2 && rnd() < (tier === 1 ? 0.3 : 0.7)) {
      const want = RES.filter(k => need[k]).sort((a, b) => need[b] - need[a])[0];
      const spare = RES.filter(k => sur[k] > 0 && !need[k]).sort((a, b) => sur[b] - sur[a]);
      if (want && spare.length) {
        memo.offers++;
        const give = memo.offers >= 2 && sur[spare[0]] >= 2 ? { [spare[0]]: 2 } : { [spare[0]]: 1 };
        return { type: 'offerTrade', give, get: { [want]: 1 } };
      }
      if (want && !spare.length && sumRes(p.res) >= 3 && memo.offers === 0) {
        memo.offers++;
        return { type: 'offerTrade', give: {}, get: { [want]: 1 } };
      }
    }
    memo.bank = memo.bank || 0;
    if (memo.bank < 4) {
      for (const k of RES) {
        if (!need[k]) continue;
        for (const s of RES) {
          if (s === k) continue;
          if (sur[s] >= ratios[s] && state.bank[k] > 0) { memo.bank++; return { type: 'bankTrade', give: s, get: k }; }
        }
      }
    }
  }
  if (sumRes(p.res) >= 8 && (memo.dump || 0) < 6) {
    memo.dump = (memo.dump || 0) + 1;
    if (state.deck.length && !isTK(state) && has(p.res, costOf(state, pid, 'card'))) return { type: 'build', what: 'card' };
    const rt = routeTowardBest(state, pid, tier);
    if (rt && has(p.res, rtCost(state, rt))) return { type: 'build', what: rt.kind, at: rt.edge };
    const ratios = harborRatios(state, pid);
    const need = g ? missing(p.res, COST[g]) : {};
    const want = RES.filter(k => state.bank[k] > 0).sort((a, b) => (need[b] || 0) - (need[a] || 0) || p.res[a] - p.res[b])[0];
    const give = RES.filter(k => k !== want && p.res[k] >= ratios[k]).sort((a, b) => p.res[b] - p.res[a])[0];
    if (want && give) return { type: 'bankTrade', give, get: want };
  }
  return { type: 'endTurn' };
}

// Rivers & Caravans: spend coins on what the goal is missing, send caravans past your own buildings.
function caravanMove(state, pid, tier, memo) {
  const p = state.players[pid];
  if (state.options.isles && state.phase === 'main' && state.current === pid) {
    const st = stormable(state, pid);
    if (st.length && !state.stormed && has(p.res, COST.storm) && (tier >= 2 || rnd() < 0.5)) return { type: 'stormFort', at: st[0] };
    const hasHarbor = Object.keys(state.buildings).some(v => state.buildings[v].owner === pid && state.board.vertices[v].harbor);
    if (hasHarbor && p.light < 4 && has(p.res, LIGHT_STAGES[p.light]) && sumRes(p.res) - sumRes(LIGHT_STAGES[p.light]) >= (tier >= 3 ? 1 : 3) && (memo.light || 0) < 1) { memo.light = 1; return { type: 'build', what: 'light' }; }
  }
  if (state.options.fleets && !p.swift && has(p.res, COST.swift) && sumRes(p.res) >= (tier >= 3 ? 5 : 7) && Object.keys(state.ships).length) return { type: 'build', what: 'swift' };
  if (!state.options.caravans) return null;
  const g = goal(state, pid);
  const need = g ? missing(p.res, COST[g]) : {};
  const want = RES.filter(k => need[k] && state.bank[k] > 0).sort((a, b) => need[b] - need[a])[0];
  const keep = tier >= 3 && state.purse === pid ? 1 : 0;
  if (want && p.coins - keep >= COIN_PRICE && state.coinBuys < 2 && sumRes(need) <= 2) return { type: 'build', what: 'coinbuy', at: want };
  if ((memo.camels || 0) < 1 && has(p.res, COST.caravan) && (p.res.grain - (need.grain === undefined && g ? (COST[g].grain || 0) : 0) >= 1)) {
    const ts = caravanTargets(state);
    if (ts.length && (tier >= 2 || rnd() < 0.4) && (sumRes(p.res) >= 6 || tier >= 3)) {
      const B = state.board;
      const sc = e => B.edges[e].v.reduce((s, v) => s + (state.buildings[v] ? (state.buildings[v].owner === pid ? 3 : -1) : 0), 0) + rnd();
      ts.sort((a, b) => sc(b) - sc(a));
      memo.camels = (memo.camels || 0) + 1;
      return { type: 'build', what: 'caravan', at: ts[0] };
    }
  }
  return null;
}

// Wardens & Raiders: chase the bandit, guard against raids, climb halls.
function wardenMove(state, pid, tier, memo) {
  if (!state.options.wardens) return null;
  const p = state.players[pid];
  memo.w = memo.w || 0;
  if (memo.w > 6) return null;
  const B = state.board;
  const mine = myWardens(state, pid);
  const hitsMe = state.board.hexes[state.bandit].vertices.some(v => state.buildings[v] && state.buildings[v].owner === pid);
  const ch = chaseTargets(state, pid);
  if (hitsMe && ch.length && tier >= 2 && !robberLocked(state)) { memo.w++; return { type: 'chaseBandit', at: ch[0] }; }
  const iHaveTown = Object.values(state.buildings).some(b => b.owner === pid && b.type === 'town');
  const str = raidStrength(state);
  const total = state.players.reduce((s, q) => s + defenseOf(state, q.id), 0);
  const owners = state.players.filter(q => Object.values(state.buildings).some(b => b.owner === q.id && b.type === 'town'));
  const myDef = defenseOf(state, pid);
  const lowest = owners.length && Math.min(...owners.map(q => defenseOf(state, q.id))) >= myDef;
  const near = state.raid.pos >= (tier >= 3 ? 3 : 4);
  const worried = iHaveTown && near && (total < str || lowest) && tier >= 2 || (tier === 1 && iHaveTown && near && rnd() < 0.5);
  const wantShield = tier >= 3 && near && str > 0;
  if (worried || wantShield) {
    const idle = mine.filter(w => !w.active).sort((a, b) => b.rank - a.rank);
    if (idle.length && has(p.res, costOf(state, pid, 'rally'))) { memo.w++; return { type: 'build', what: 'rally', at: idle[0].v }; }
    const act = mine.filter(w => w.active && w.rank < wardenMaxRank(state, pid) && w.promoted !== state.turn && (!isTK(state) || knightCount(state, pid, w.rank + 1) < 2));
    if (act.length && has(p.res, costOf(state, pid, 'promote')) && (worried || rnd() < 0.5)) { memo.w++; return { type: 'build', what: 'promote', at: act[0].v }; }
  }
  const wantMore = mine.length < (tier >= 3 ? 4 : 3) && (iHaveTown || mine.length === 0 && state.turn > 12);
  if (p.freeKnight && legalWardenSpots(state, pid).length) return { type: 'build', what: 'warden', at: legalWardenSpots(state, pid)[0] };
  if (p.freePromote) { const t = progTargets(state, pid, 'smith') || []; if (t.length) return { type: 'build', what: 'promote', at: t[0] }; }
  if (p.freeWall && legalWalls(state, pid).length) return { type: 'build', what: 'wall', at: legalWalls(state, pid)[0] };
  if (wantMore && p.wardensLeft && (!isTK(state) || knightCount(state, pid, 1) < 2) && has(p.res, COST.warden) && (worried || wantShield || sumRes(p.res) >= 7 || mine.length === 0)) {
    const spots = legalWardenSpots(state, pid);
    if (spots.length) {
      const score = v => B.vertices[v].hexes.reduce((s, h) => s + (B.hexes[h].vertices.some(x => state.buildings[x] && state.buildings[x].owner === pid) ? PIPS(B.hexes[h].token) : 0), 0)
        + (B.vertices[v].hexes.includes(state.bandit) ? 3 : 0);
      spots.sort((a, b) => score(b) - score(a));
      memo.w++;
      return { type: 'build', what: 'warden', at: spots[0] };
    }
  }
  // palisade when the hand is getting big
  if ((memo.walls || 0) < 1 && has(p.res, COST.wall) && Object.values(p.res).reduce((a, b) => a + b, 0) >= 7) {
    const ws = legalWalls(state, pid);
    if (ws.length && (tier >= 2 || rnd() < 0.5)) { memo.walls = (memo.walls || 0) + 1; return { type: 'build', what: 'wall', at: ws[0] }; }
  }
  if (iHaveTown && (memo.halls || 0) < 3) {
    const g = goal(state, pid);
    const need = g ? COST[g] : {};
    const order = Object.keys(HALLS).sort((a, b) => {
      const ca = state.hallCharter[a] === null ? 0 : 1, cb = state.hallCharter[b] === null ? 0 : 1;
      return ca - cb || p.halls[b] - p.halls[a];
    });
    for (const k of order) {
      const lvl = p.halls[k];
      if (isTK(state)) {
        if (lvl >= 5) continue;
        const spare = (p.wares && p.wares[HALL_WARE[k]]) || 0, cost = lvl + 1 - (p.hoist === state.turn ? 1 : 0);
        if (spare >= cost && (tier >= 2 || rnd() < 0.6)) { memo.halls = (memo.halls || 0) + 1; return { type: 'build', what: 'hall', at: k }; }
        continue;
      }
      if (lvl >= 4) continue;
      if (lvl >= 3 && state.hallCharter[k] !== null) continue;
      const spare = (p.wares && p.wares[HALL_WARE[k]]) || 0;
      if (spare >= lvl + 1 && (tier >= 2 || rnd() < 0.5)) { memo.halls = (memo.halls || 0) + 1; return { type: 'build', what: 'hall', at: k }; }
    }
  }
  return null;
}

function tryBuild(state, pid, tier, memo) {
  const p = state.players[pid];
  if (tier === 1 && rnd() < 0.1) return null;
  if (p.townsLeft && has(p.res, COST.town)) {
    const towns = legalTowns(state, pid);
    if (towns.length) {
      towns.sort((a, b) => vertexScore(state, pid, b, tier) - vertexScore(state, pid, a, tier));
      return { type: 'build', what: 'town', at: towns[0] };
    }
  }
  if (p.villagesLeft && has(p.res, COST.village)) {
    const spots = legalVillages(state, pid, false);
    if (spots.length) {
      spots.sort((a, b) => vertexScore(state, pid, b, tier) - vertexScore(state, pid, a, tier));
      return { type: 'build', what: 'village', at: spots[0] };
    }
  }
  const g = goal(state, pid);
  if ((g === 'road' || g === 'ship') && has(p.res, COST[g]) && (memo.routes || 0) < 4) {
    const rt = routeTowardBest(state, pid, tier);
    if (rt && has(p.res, rtCost(state, rt))) { memo.routes = (memo.routes || 0) + 1; return { type: 'build', what: rt.kind, at: rt.edge }; }
  }
  if (state.deck.length && !isTK(state) && has(p.res, costOf(state, pid, 'card'))) {
    const hurts = g === 'town' && (p.res.ore < 4 || p.res.grain < 3);
    if (g === 'card' || (!hurts && (tier >= 3 || rnd() < 0.5) && sumRes(p.res) >= 6)) return { type: 'build', what: 'card' };
  }
  if (tier >= 3 && sumRes(p.res) >= 6 && (memo.routes || 0) < 2) {
    const rt = routeTowardBest(state, pid, tier);
    if (rt && has(p.res, rtCost(state, rt))) { memo.routes = (memo.routes || 0) + 1; return { type: 'build', what: rt.kind, at: rt.edge }; }
  }
  return null;
}

// Towns & Knights: play progress cards with simple, sensible targets.
function progMove(state, pid, tier, memo) {
  const p = state.players[pid];
  memo.pg = memo.pg || 0;
  if (memo.pg > 4 || !p.prog.length) return null;
  if (tier === 1 && rnd() < 0.4) return null;
  const have = t => p.prog.some(c => c.type === t);
  const go = (card, extra) => { memo.pg++; return { type: 'playProg', card, ...(extra || {}) }; };
  const opp = state.players.filter(q => q.id !== pid);
  const g = goal(state, pid), need = g ? missing(p.res, COST[g]) : {};
  for (const c of ['warchief', 'watermill', 'quarry', 'feast', 'wrecker', 'tharbor']) {
    if (!have(c)) continue;
    if (c === 'warchief' && !(myWardens(state, pid).some(w => !w.active) && state.raid.pos >= 4)) continue;
    if (c === 'wrecker' && !opp.some(q => visibleVP(state, q.id) >= visibleVP(state, pid))) continue;
    if (c === 'feast' && !opp.some(q => visibleVP(state, q.id) > visibleVP(state, pid))) continue;
    if (c === 'tharbor' && !opp.some(q => Object.values(q.wares).some(n => n > 0))) continue;
    if ((c === 'watermill' || c === 'quarry') && !state.board.hexes.some(h => h.terrain === (c === 'watermill' ? 'fields' : 'mountains') && h.vertices.some(v => state.buildings[v] && state.buildings[v].owner === pid))) continue;
    return go(c);
  }
  if (have('rcorner')) { const k = RES.slice().sort((a, b) => (need[b] || 0) - (need[a] || 0))[0]; return go('rcorner', { res: k }); }
  if (have('gcorner')) { const k = Object.keys(TK).sort((a, b) => p.halls[b] - p.halls[a]).map(t => TK[t].ware)[0]; return go('gcorner', { res: k }); }
  if (have('mtrader')) { const t = progTargets(state, pid, 'mtrader'); if (t.length) return go('mtrader', { target: t[0] }); }
  if (have('snoop')) { const t = progTargets(state, pid, 'snoop'); if (t.length) return go('snoop', { target: t[0] }); }
  if (have('turncoat')) { const t = progTargets(state, pid, 'turncoat'); if (t.length && p.wardensLeft) return go('turncoat', { target: t[0] }); }
  if (have('trader') && progTargets(state, pid, 'trader').length && (!state.merchant || state.merchant.pid !== pid)) return go('trader');
  if (have('scheme') && progTargets(state, pid, 'scheme').length) return go('scheme');
  if (have('abbot') && !robberLocked(state)) return go('abbot');
  if (have('roadcrew') && (p.roadsLeft + (p.shipsLeft || 0)) >= 2 && legalVillages(state, pid, false).length === 0) return go('roadcrew');
  if (have('smith') && (progTargets(state, pid, 'smith') || []).length) return go('smith');
  if (have('mason') && legalWalls(state, pid).length) return go('mason');
  if (have('herbalist') && legalTowns(state, pid).length && p.townsLeft && p.res.ore >= 2 && p.res.grain >= 1) return go('herbalist');
  if (have('hoist') && Object.keys(TK).some(k => p.halls[k] < 5 && (p.wares[TK[k].ware] || 0) >= p.halls[k])) return go('hoist');
  if (have('tfleet')) { const k = RES.filter(r => p.res[r] >= 2 && !need[r]).sort((a, b) => p.res[b] - p.res[a])[0]; if (k && sumRes(need)) return go('tfleet', { res: k }); }
  return null;
}
function decidePick(state, pid) {
  const pk = state.pick, p = state.players[pid];
  if (pk.kind === 'hand') {
    const q = state.players[pk.target];
    if (pk.card === 'snoop') { const pref = ['diviner', 'smith', 'warchief', 'rcorner', 'trader', 'mtrader']; const c = q.prog.slice().sort((a, b) => (pref.indexOf(b.type) - pref.indexOf(a.type)))[0]; return { type: 'pickTarget', take: [c.type] }; }
    const pool = [];
    for (const k of RES) for (let i = 0; i < q.res[k]; i++) pool.push(k);
    for (const k of ['yarn', 'parchment', 'steel']) for (let i = 0; i < ((q.wares && q.wares[k]) || 0); i++) pool.unshift(k);
    return { type: 'pickTarget', take: pool.slice(0, pk.n) };
  }
  if (pk.card === 'trader') {
    const best = pk.targets.slice().sort((a, b) => PIPS(state.board.hexes[b].token) - PIPS(state.board.hexes[a].token))[0];
    return { type: 'pickTarget', id: best };
  }
  if (pk.card === 'envoy') { const t = pk.targets.find(e => state.roads[e] !== pid); return t !== undefined ? { type: 'pickTarget', id: t } : { type: 'cancelPick' }; }
  if (pk.card === 'scheme') return { type: 'pickTarget', id: pk.targets[0] };
  if (pk.card === 'tinkerer') {
    const mine = h => state.board.hexes[h].vertices.some(v => state.buildings[v] && state.buildings[v].owner === pid);
    if (pk.first === null) { const t = pk.targets.filter(mine).sort((a, b) => PIPS(state.board.hexes[a].token) - PIPS(state.board.hexes[b].token))[0]; return { type: 'pickTarget', id: t !== undefined ? t : pk.targets[0] }; }
    const t = pk.targets.filter(h => !mine(h)).sort((a, b) => PIPS(state.board.hexes[b].token) - PIPS(state.board.hexes[a].token))[0];
    return { type: 'pickTarget', id: t !== undefined ? t : pk.targets[0] };
  }
  void p; return { type: 'cancelPick' };
}
