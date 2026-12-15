// Computer opponents. decide(state, pid) returns the next action for a bot, or null.
import { RES, TERRAIN, PIPS } from './board.js';
import {
  COST, sumRes, harborRatios, legalVillages, legalRoads, legalTowns, canVillage, vertexFree,
  stealTargets, banditAllowed, totalVP, visibleVP,
} from './engine.js';

const has = (r, c) => RES.every(k => (r[k] || 0) >= (c[k] || 0));
const missing = (r, c) => { const m = {}; for (const k of RES) { const d = (c[k] || 0) - (r[k] || 0); if (d > 0) m[k] = d; } return m; };

function rnd() { return Math.random(); }
function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }

// production per resource for a player (expected pips)
function production(state, pid) {
  const prod = { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 };
  for (const [v, b] of Object.entries(state.buildings)) {
    if (b.owner !== pid) continue;
    for (const h of state.board.vertices[v].hexes) {
      const hx = state.board.hexes[h];
      const r = TERRAIN[hx.terrain].res;
      if (r && hx.id !== state.bandit) prod[r] += PIPS(hx.token) * (b.type === 'town' ? 2 : 1);
    }
  }
  return prod;
}

function vertexScore(state, pid, v, diff) {
  const vert = state.board.vertices[v];
  const prod = production(state, pid);
  let s = 0;
  const kinds = new Set();
  for (const h of vert.hexes) {
    const hx = state.board.hexes[h];
    const r = TERRAIN[hx.terrain].res;
    if (!r) continue;
    let pips = PIPS(hx.token);
    if (hx.id === state.bandit) pips *= 0.5;
    let w = 1;
    if (diff !== 'easy') {
      // value scarce resources and ones we lack
      if (prod[r] === 0) w += 0.35;
      if (r === 'ore' || r === 'grain') w += 0.1;
      if (kinds.has(r)) w -= 0.15;
    }
    s += pips * w;
    kinds.add(r);
  }
  if (vert.harbor && diff !== 'easy') {
    if (vert.harbor === 'any') s += 1.2;
    else s += prod[vert.harbor] >= 5 ? 2.5 : 0.6;
  }
  return s;
}

// BFS from player's network to find best road toward an open village spot.
function roadTowardBest(state, pid, diff) {
  const B = state.board;
  const start = new Set();
  for (const [e, o] of Object.entries(state.roads)) if (o === pid) for (const v of B.edges[e].v) {
    const b = state.buildings[v];
    if (!b || b.owner === pid) start.add(v);
  }
  for (const [v, b] of Object.entries(state.buildings)) if (b.owner === pid) start.add(+v);
  const dist = new Map(), firstEdge = new Map();
  const q = [];
  for (const v of start) { dist.set(v, 0); q.push(v); }
  let best = null, bestScore = -1;
  while (q.length) {
    const v = q.shift();
    const d = dist.get(v);
    if (d > 0 && vertexFree(state, v)) {
      const sc = vertexScore(state, pid, v, diff) / (1 + 0.6 * (d - 1));
      if (sc > bestScore) { bestScore = sc; best = v; }
    }
    if (d >= 4) continue;
    const b = state.buildings[v];
    if (d > 0 && b && b.owner !== pid) continue;
    for (const e of B.vertices[v].edges) {
      if (state.roads[e] !== undefined) continue;
      const ed = B.edges[e];
      const w = ed.v[0] === v ? ed.v[1] : ed.v[0];
      if (dist.has(w)) continue;
      const wb = state.buildings[w];
      if (wb && wb.owner !== pid) continue;
      dist.set(w, d + 1);
      firstEdge.set(w, d === 0 ? e : firstEdge.get(v));
      q.push(w);
    }
  }
  if (best === null) {
    const roads = legalRoads(state, pid);
    return roads.length ? { edge: pick(roads), score: 0 } : null;
  }
  return { edge: firstEdge.get(best), target: best, score: bestScore };
}

function goal(state, pid) {
  const p = state.players[pid];
  const diff = p.difficulty;
  const spots = legalVillages(state, pid, false);
  if (p.townsLeft && legalTowns(state, pid).length) {
    const tm = sumRes(missing(p.res, COST.town));
    const vm = sumRes(missing(p.res, COST.village));
    if (!spots.length || !p.villagesLeft || tm <= vm) return 'town';
  }
  if (spots.length && p.villagesLeft) return 'village';
  const rt = roadTowardBest(state, pid, diff);
  if (rt && p.roadsLeft && (p.villagesLeft || !state.deck.length)) {
    if (rt.target !== undefined) return 'road';
  }
  if (state.deck.length) return 'card';
  if (rt && p.roadsLeft) return 'road';
  return null;
}

function surplus(p, g) {
  const need = g ? COST[g] : {};
  const s = {};
  for (const k of RES) s[k] = Math.max(0, p.res[k] - (need[k] || 0));
  return s;
}

function decideDiscard(state, pid) {
  const p = state.players[pid];
  let n = state.discard[pid];
  const g = goal(state, pid);
  const need = g ? COST[g] : {};
  const res = { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 };
  const left = { ...p.res };
  while (n > 0) {
    let bestK = null, bestV = -Infinity;
    for (const k of RES) {
      if (left[k] <= 0) continue;
      const v = left[k] - (need[k] || 0) * 1.5;
      if (v > bestV) { bestV = v; bestK = k; }
    }
    left[bestK]--; res[bestK]++; n--;
  }
  return { type: 'discard', res };
}

function decideBandit(state, pid) {
  const p = state.players[pid];
  const diff = p.difficulty;
  let best = null, bestS = -Infinity;
  const allowed = state.board.hexes.filter(h => banditAllowed(state, pid, h.id));
  const candidates = allowed.length ? allowed : state.board.hexes.filter(h => h.id !== state.bandit);
  const leader = state.players.filter(q => q.id !== pid).sort((a, b) => visibleVP(state, b.id) - visibleVP(state, a.id))[0];
  for (const h of candidates) {
    let s = diff === 'easy' ? rnd() * 3 : 0;
    for (const v of h.vertices) {
      const b = state.buildings[v];
      if (!b) continue;
      const m = b.type === 'town' ? 2 : 1;
      if (b.owner === pid) s -= 10 * m;
      else {
        let w = 1;
        if (diff === 'hard' && leader && b.owner === leader.id) w = 1.8;
        s += PIPS(h.token) * m * w;
        if (sumRes(state.players[b.owner].res) > 0) s += 0.5;
      }
    }
    if (s > bestS) { bestS = s; best = h.id; }
  }
  const targets = stealTargets(state, pid, best);
  let target;
  if (targets.length) {
    if (diff === 'hard') target = targets.sort((a, b) => visibleVP(state, b) - visibleVP(state, a) || state.players[b].res && 0)[0];
    else target = targets.sort((a, b) => sumRes(state.players[b].res) - sumRes(state.players[a].res))[0];
    if (diff === 'easy') target = pick(targets);
  }
  return { type: 'moveBandit', hex: best, target };
}

function decideSetup(state, pid) {
  const p = state.players[pid];
  const diff = p.difficulty;
  if (state.setup.step === 'village') {
    const spots = legalVillages(state, pid, true);
    const scored = spots.map(v => ({ v, s: vertexScore(state, pid, v, diff) + (diff === 'easy' ? rnd() * 4 : rnd() * 0.3) }));
    scored.sort((a, b) => b.s - a.s);
    return { type: 'placeVillage', vertex: scored[0].v };
  }
  const roads = legalRoads(state, pid, state.setup.lastVertex);
  // point road toward the best open spot two steps away
  let best = roads[0], bs = -1;
  for (const e of roads) {
    const ed = state.board.edges[e];
    const w = ed.v[0] === state.setup.lastVertex ? ed.v[1] : ed.v[0];
    let s = rnd() * 0.5;
    for (const x of state.board.vertices[w].adj) if (x !== state.setup.lastVertex && vertexFree(state, x)) s = Math.max(s, vertexScore(state, pid, x, diff));
    if (s > bs) { bs = s; best = e; }
  }
  return { type: 'placeRoad', edge: best };
}

function respondToOffer(state, pid) {
  const o = state.offer;
  const p = state.players[pid];
  const diff = p.difficulty;
  if (!has(p.res, o.get)) return { type: 'respondTrade', id: o.id, accept: false };
  const fromVP = totalVP(state, o.from);
  if (diff !== 'easy' && fromVP >= state.options.vpToWin - 2) return { type: 'respondTrade', id: o.id, accept: false };
  if (diff === 'easy') return { type: 'respondTrade', id: o.id, accept: rnd() < 0.45 };
  const g = goal(state, pid);
  const need = g ? missing(p.res, COST[g]) : {};
  const sur = surplus(p, g);
  const giveN = sumRes(o.get), getN = sumRes(o.give);
  const helps = RES.some(k => (o.give[k] || 0) > 0 && (need[k] || 0) > 0);
  const cheap = RES.every(k => (o.get[k] || 0) <= sur[k]);
  let accept = helps && cheap && getN >= giveN;
  if (diff === 'medium' && helps && cheap && getN >= giveN - 1 && rnd() < 0.5) accept = true;
  if (diff === 'hard' && accept && getN === giveN && rnd() < 0.15) accept = false;
  return { type: 'respondTrade', id: o.id, accept };
}

export function needsBotAction(state) {
  // Returns [pid, action] for the next bot that must act, or null.
  if (state.phase === 'over') return null;
  const bots = state.players.filter(p => p.kind === 'bot');
  if (!bots.length) return null;
  if (state.phase === 'discard') {
    for (const b of bots) if (b.id in state.discard) return [b.id, decideDiscard(state, b.id)];
    return null;
  }
  if (state.offer && state.offer.from !== undefined) {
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
  const diff = p.difficulty;
  const memo = state.botTurn || (state.botTurn = {});
  if (state.phase === 'setup') return decideSetup(state, pid);
  if (state.phase === 'bandit') return decideBandit(state, pid);
  if (state.phase === 'roadwork') {
    const rt = roadTowardBest(state, pid, diff);
    return rt ? { type: 'placeRoad', edge: rt.edge } : { type: 'endRoadwork' };
  }
  if (state.phase === 'roll') {
    if (diff !== 'easy' && !state.devPlayed) {
      const k = p.dev.find(d => d.type === 'militia' && d.turn < state.turn);
      const blocked = state.board.hexes[state.bandit].vertices.some(v => state.buildings[v] && state.buildings[v].owner === pid);
      if (k && (blocked || (diff === 'hard' && p.knights >= 2 && state.largestArmy !== pid))) return { type: 'playCard', card: 'militia' };
    }
    return { type: 'roll' };
  }
  if (state.phase === 'extra') {
    const a = tryBuild(state, pid, diff, memo, true);
    return a || { type: 'endTurn' };
  }
  if (state.phase !== 'main') return null;

  // pending own offer
  if (state.offer && state.offer.from === pid) {
    const o = state.offer;
    const yes = Object.entries(o.responses).filter(([, r]) => r === 'yes').map(([k]) => +k);
    if (yes.length) return { type: 'confirmTrade', id: o.id, with: yes[0] };
    const eligible = state.players.filter(q => q.id !== pid && (!o.to || o.to.includes(q.id)));
    const allAnswered = eligible.every(q => q.id in o.responses);
    if (allAnswered || Date.now() - o.at > 20000) return { type: 'cancelTrade' };
    return null; // wait for humans
  }

  // fortune cards
  if (!state.devPlayed) {
    const playable = p.dev.filter(d => d.turn < state.turn).map(d => d.type);
    if (diff !== 'easy' || rnd() < 0.5) {
      const g = goal(state, pid);
      const need = g ? missing(p.res, COST[g]) : {};
      if (playable.includes('militia') && (diff === 'hard' ? (p.knights >= 1 || state.board.hexes[state.bandit].vertices.some(v => state.buildings[v]?.owner === pid)) : state.board.hexes[state.bandit].vertices.some(v => state.buildings[v]?.owner === pid)))
        return { type: 'playCard', card: 'militia' };
      if (playable.includes('roadwork') && p.roadsLeft >= 2 && legalVillages(state, pid, false).length === 0) {
        const rt = roadTowardBest(state, pid, diff);
        if (rt && rt.target !== undefined) return { type: 'playCard', card: 'roadwork' };
      }
      if (playable.includes('windfall') && sumRes(need) >= 1 && sumRes(need) <= 2) {
        const ks = []; for (const k of RES) for (let i = 0; i < (need[k] || 0); i++) ks.push(k);
        if (ks.length === 1) ks.push(g === 'town' ? 'ore' : 'grain');
        if (ks.every(k => state.bank[k] > 0)) return { type: 'playCard', card: 'windfall', res: ks[0], res2: ks[1] };
      }
      if (playable.includes('monopoly')) {
        let best = null, bc = 0;
        for (const k of RES) {
          const c = state.players.reduce((s, q) => s + (q.id === pid ? 0 : q.res[k]), 0);
          if (c > bc) { bc = c; best = k; }
        }
        if (bc >= (diff === 'hard' ? 4 : 3)) return { type: 'playCard', card: 'monopoly', res: best };
      }
      if (playable.includes('militia') && diff === 'hard' && state.largestArmy !== pid) {
        const holder = state.largestArmy === null ? 2 : state.players[state.largestArmy].knights;
        if (p.knights + 1 > holder) return { type: 'playCard', card: 'militia' };
      }
    }
  }

  const b = tryBuild(state, pid, diff, memo, false);
  if (b) return b;

  // trading toward goal
  const g = goal(state, pid);
  if (g && diff !== 'easy') {
    const need = missing(p.res, COST[g]);
    const sur = surplus(p, g);
    const ratios = harborRatios(state, pid);
    memo.bank = memo.bank || 0;
    if (memo.bank < 4) {
      for (const k of RES) {
        if (!need[k]) continue;
        for (const s of RES) {
          if (s === k) continue;
          if (sur[s] >= ratios[s] && state.bank[k] > 0) {
            // only trade if it gets us closer and we don't need s
            memo.bank++;
            return { type: 'bankTrade', give: s, get: k };
          }
        }
      }
    }
    // propose a 1:1 to players once per turn
    if (!memo.offered && sumRes(need) <= 2) {
      const want = RES.find(k => need[k]);
      const give = RES.filter(k => sur[k] > 0 && !need[k]).sort((a, b) => sur[b] - sur[a])[0];
      if (want && give) {
        memo.offered = true;
        return { type: 'offerTrade', give: { [give]: 1 }, get: { [want]: 1 } };
      }
    }
  } else if (g && diff === 'easy' && !memo.bank) {
    const need = missing(p.res, COST[g]);
    const ratios = harborRatios(state, pid);
    const k = RES.find(x => need[x]);
    const s = RES.find(x => x !== k && p.res[x] >= ratios[x] + 1);
    memo.bank = 1;
    if (k && s && state.bank[k] > 0) return { type: 'bankTrade', give: s, get: k };
  }
  // don't sit on a big hand: a 7 would cost half of it
  if (sumRes(p.res) >= 8 && (memo.dump || 0) < 6) {
    memo.dump = (memo.dump || 0) + 1;
    if (state.deck.length && has(p.res, COST.card)) return { type: 'build', what: 'card' };
    if (p.roadsLeft && has(p.res, COST.road)) {
      const rt = roadTowardBest(state, pid, diff);
      if (rt && rt.edge !== undefined) return { type: 'build', what: 'road', at: rt.edge };
    }
    const ratios = harborRatios(state, pid);
    const g2 = goal(state, pid);
    const need = g2 ? missing(p.res, COST[g2]) : {};
    const want = RES.filter(k => state.bank[k] > 0).sort((a, b) => (need[b] || 0) - (need[a] || 0) || p.res[a] - p.res[b])[0];
    const give = RES.filter(k => k !== want && p.res[k] >= ratios[k]).sort((a, b) => p.res[b] - p.res[a])[0];
    if (want && give) return { type: 'bankTrade', give, get: want };
  }
  return { type: 'endTurn' };
}

function tryBuild(state, pid, diff, memo, extra) {
  const p = state.players[pid];
  if (diff === 'easy' && rnd() < 0.15) return null;
  if (p.townsLeft && has(p.res, COST.town)) {
    const towns = legalTowns(state, pid);
    if (towns.length) {
      towns.sort((a, b) => vertexScore(state, pid, b, diff) - vertexScore(state, pid, a, diff));
      return { type: 'build', what: 'town', at: towns[0] };
    }
  }
  if (p.villagesLeft && has(p.res, COST.village)) {
    const spots = legalVillages(state, pid, false);
    if (spots.length) {
      spots.sort((a, b) => vertexScore(state, pid, b, diff) - vertexScore(state, pid, a, diff));
      return { type: 'build', what: 'village', at: spots[0] };
    }
  }
  const g = goal(state, pid);
  // save for town/village rather than spending on roads/cards when close
  if (p.roadsLeft && has(p.res, COST.road) && (g === 'road' || (g === 'card' && !state.deck.length))) {
    const rt = roadTowardBest(state, pid, diff);
    if (rt && rt.edge !== undefined && (memo.roads || 0) < 3) { memo.roads = (memo.roads || 0) + 1; return { type: 'build', what: 'road', at: rt.edge }; }
  }
  if (state.deck.length && has(p.res, COST.card)) {
    const afterCard = { ...p.res }; for (const k of RES) afterCard[k] -= COST.card[k] || 0;
    const hurts = g === 'town' && (p.res.ore < 4 || p.res.grain < 3);
    if (g === 'card' || (!hurts && (diff === 'hard' || rnd() < 0.5) && sumRes(p.res) >= 6)) return { type: 'build', what: 'card' };
  }
  // long road race (hard)
  if (diff === 'hard' && p.roadsLeft && has(p.res, COST.road) && sumRes(p.res) >= 7 && (memo.roads || 0) < 2) {
    const rt = roadTowardBest(state, pid, diff);
    if (rt && rt.edge !== undefined) { memo.roads = (memo.roads || 0) + 1; return { type: 'build', what: 'road', at: rt.edge }; }
  }
  return null;
}
