// Hexstead rules engine. Pure state + actions; runs on the host (or in node for tests).
import { RES, MAPS, TERRAIN, PIPS, generateBoard, makeRng, shuffle } from './board.js';

export const COST = {
  road: { timber: 1, clay: 1 },
  village: { timber: 1, clay: 1, wool: 1, grain: 1 },
  town: { grain: 2, ore: 3 },
  card: { wool: 1, grain: 1, ore: 1 },
};
export const PIECES = { road: 15, village: 5, town: 4 };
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
  const board = generateBoard({ mapType, mode: opts.mapMode || 'random', presetId: opts.presetId, seed });
  const spec = MAPS[mapType];
  const rnd = makeRng(seed ^ 0x5bd1e995);
  const deck = [];
  for (const [k, c] of Object.entries(spec.dev)) for (let i = 0; i < c; i++) deck.push(k);
  shuffle(deck, rnd);
  const players = opts.players.map((p, i) => ({
    id: i, name: p.name, color: p.color, kind: p.kind || 'human', difficulty: p.difficulty || 'medium',
    clientId: p.clientId || null,
    res: emptyRes(), dev: [], knights: 0, roadsLeft: PIECES.road, villagesLeft: PIECES.village, townsLeft: PIECES.town,
    longest: 0,
  }));
  const bank = {}; for (const k of RES) bank[k] = spec.bank;
  // random seating order for who goes first
  const first = opts.randomFirst === false ? 0 : Math.floor(rnd() * n);
  const order = [];
  for (let i = 0; i < n; i++) order.push((first + i) % n);
  const state = {
    v: 1, seed, rng: seed ^ 0x9e3779b9,
    options: {
      vpToWin: opts.vpToWin || 10,
      friendlyBandit: !!opts.friendlyBandit,
      extraBuild: opts.extraBuild ?? (n >= 5),
    },
    board, players, bank, deck,
    buildings: {}, roads: {},
    bandit: board.banditStart,
    phase: 'setup',
    setup: { order: [...order, ...order.slice().reverse()], idx: 0, step: 'village', lastVertex: null },
    current: order[0], turnOrder: order, turn: 0,
    dice: null, rolled: false, devPlayed: false,
    discard: null, returnPhase: null, roadBuilding: 0, extra: null,
    offer: null, offerSeq: 0,
    longestRoad: null, largestArmy: null,
    winner: null, log: [], rollHist: {}, seq: 0, botTurn: {},
  };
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
  return r;
}

export function vertexFree(state, v) {
  if (state.buildings[v]) return false;
  return state.board.vertices[v].adj.every(a => !state.buildings[a]);
}
function touchesOwnRoad(state, pid, v) {
  return state.board.vertices[v].edges.some(e => state.roads[e] === pid);
}
export function canVillage(state, pid, v, setup) {
  if (!vertexFree(state, v)) return false;
  return setup || touchesOwnRoad(state, pid, v);
}
export function canRoad(state, pid, e, fromVertex) {
  if (state.roads[e] !== undefined) return false;
  const ed = state.board.edges[e];
  if (fromVertex !== undefined && fromVertex !== null) return ed.v.includes(fromVertex);
  return ed.v.some(v => {
    const b = state.buildings[v];
    if (b && b.owner === pid) return true;
    if (b && b.owner !== pid) return false;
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

export function visibleVP(state, pid) {
  let vp = 0;
  for (const b of Object.values(state.buildings)) if (b.owner === pid) vp += b.type === 'town' ? 2 : 1;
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
  const mine = Object.entries(state.roads).filter(([, o]) => o === pid).map(([e]) => +e);
  if (!mine.length) return 0;
  let best = 0;
  const blocked = v => state.buildings[v] && state.buildings[v].owner !== pid;
  const used = new Set();
  const dfs = (v, len) => {
    if (len > best) best = len;
    if (len > 0 && blocked(v)) return;
    for (const e of B.vertices[v].edges) {
      if (state.roads[e] !== pid || used.has(e)) continue;
      used.add(e);
      const ed = B.edges[e];
      dfs(ed.v[0] === v ? ed.v[1] : ed.v[0], len + 1);
      used.delete(e);
    }
  };
  const starts = new Set();
  for (const e of mine) for (const v of B.edges[e].v) starts.add(v);
  for (const v of starts) dfs(v, 0);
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
  if (state.phase === 'extra') return [state.extra.queue[0]];
  return [state.current];
}

export function stealTargets(state, pid, hex) {
  const set = new Set();
  for (const v of state.board.hexes[hex].vertices) {
    const b = state.buildings[v];
    if (b && b.owner !== pid && sumRes(state.players[b.owner].res) > 0) set.add(b.owner);
  }
  return [...set];
}
export function banditAllowed(state, pid, hex) {
  if (hex === state.bandit) return false;
  if (!state.options.friendlyBandit) return true;
  // friendly: can't block a hex touching a player with <=2 visible points (unless it's only you)
  for (const v of state.board.hexes[hex].vertices) {
    const b = state.buildings[v];
    if (b && b.owner !== pid && visibleVP(state, b.owner) <= 2) return false;
  }
  return true;
}

// ---------- actions ----------
const ok = () => ({ ok: true });
const err = e => ({ ok: false, error: e });

export function apply(state, pid, a) {
  if (!a || typeof a.type !== 'string') return err('Bad action');
  if (state.phase === 'over') return err('Game is over');
  const fn = ACTIONS[a.type];
  if (!fn) return err('Unknown action');
  const before = state.seq;
  const r = fn(state, pid, a);
  if (r.ok) { state.seq = before + 1; checkWin(state); }
  return r;
}

function isTurn(state, pid) { return state.current === pid; }
function bump(state) {}

const ACTIONS = {
  placeVillage(state, pid, { vertex }) {
    if (state.phase !== 'setup' || !isTurn(state, pid) || state.setup.step !== 'village') return err('Not now');
    if (!canVillage(state, pid, vertex, true)) return err('Too close to another building');
    const p = state.players[pid];
    state.buildings[vertex] = { owner: pid, type: 'village' };
    p.villagesLeft--;
    state.setup.step = 'road'; state.setup.lastVertex = vertex;
    const second = state.setup.idx >= state.players.length;
    if (second) {
      const got = [];
      for (const h of state.board.vertices[vertex].hexes) {
        const r = TERRAIN[state.board.hexes[h].terrain].res;
        if (r && state.bank[r] > 0) { p.res[r]++; state.bank[r]--; got.push(r); }
      }
      log(state, `${p.name} founds a village${got.length ? ' and collects ' + got.join(', ') : ''}.`, { res: got, pid });
    } else log(state, `${p.name} founds a village.`);
    return ok();
  },
  placeRoad(state, pid, { edge }) {
    if (state.phase === 'roadwork') return buildRoad(state, pid, edge, true);
    if (state.phase !== 'setup' || !isTurn(state, pid) || state.setup.step !== 'road') return err('Not now');
    if (!canRoad(state, pid, edge, state.setup.lastVertex)) return err('Road must touch your new village');
    state.roads[edge] = pid; state.players[pid].roadsLeft--;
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
  },
  roll(state, pid) {
    if (state.phase !== 'roll' || !isTurn(state, pid)) return err('Not now');
    const d1 = 1 + Math.floor(rand(state) * 6), d2 = 1 + Math.floor(rand(state) * 6);
    const sum = d1 + d2;
    state.dice = [d1, d2]; state.rolled = true;
    state.rollHist[sum] = (state.rollHist[sum] || 0) + 1;
    const p = state.players[pid];
    if (sum === 7) {
      log(state, `${p.name} rolls 7 — the bandit stirs!`, { kind: 'roll', dice: state.dice, pid });
      const discard = {};
      for (const q of state.players) {
        const c = sumRes(q.res);
        if (c > 7) discard[q.id] = Math.floor(c / 2);
      }
      state.returnPhase = 'main';
      if (Object.keys(discard).length) { state.discard = discard; state.phase = 'discard'; }
      else state.phase = 'bandit';
      return ok();
    }
    // production
    const gains = state.players.map(() => emptyRes());
    for (const h of state.board.hexes) {
      if (h.token !== sum || h.id === state.bandit) continue;
      const r = TERRAIN[h.terrain].res;
      for (const v of h.vertices) {
        const b = state.buildings[v];
        if (b) gains[b.owner][r] += b.type === 'town' ? 2 : 1;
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
      if (got.length) parts.push(`${state.players[i].name}: ${got.join(', ')}`);
    });
    log(state, `${p.name} rolls ${sum}.${parts.length ? ' ' + parts.join(' · ') : ' Nothing produced.'}`, { kind: 'roll', dice: state.dice, pid, gains });
    state.phase = 'main';
    return ok();
  },
  discard(state, pid, { res }) {
    if (state.phase !== 'discard' || !(pid in state.discard)) return err('Not now');
    const need = state.discard[pid];
    const p = state.players[pid];
    if (!res || sumRes(res) !== need) return err(`Choose exactly ${need} cards`);
    if (!RES.every(k => (res[k] || 0) >= 0 && (res[k] || 0) <= p.res[k])) return err('You don\'t have those');
    for (const k of RES) { p.res[k] -= res[k] || 0; state.bank[k] += res[k] || 0; }
    delete state.discard[pid];
    log(state, `${p.name} discards ${need}.`);
    if (!Object.keys(state.discard).length) { state.discard = null; state.phase = 'bandit'; }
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
    state.bandit = hex;
    const p = state.players[pid];
    const targets = stealTargets(state, pid, hex);
    let msg = `${p.name} moves the bandit`;
    if (targets.length) {
      const t = targets.includes(target) ? target : (targets.length === 1 ? targets[0] : null);
      if (t === null) return err('Choose who to steal from');
      const q = state.players[t];
      const pool = [];
      for (const k of RES) for (let i = 0; i < q.res[k]; i++) pool.push(k);
      const r = pool[Math.floor(rand(state) * pool.length)];
      q.res[r]--; p.res[r]++;
      msg += ` and takes a card from ${q.name}`;
      log(state, msg + '.', { kind: 'steal', from: t, to: pid, secret: r });
    } else log(state, msg + '.');
    state.phase = state.returnPhase || 'main';
    state.returnPhase = null;
    return ok();
  },
  build(state, pid, { what, at }) {
    const inExtra = state.phase === 'extra' && state.extra.queue[0] === pid;
    if (!inExtra && (state.phase !== 'main' || !isTurn(state, pid))) return err('Not now');
    const p = state.players[pid];
    if (what === 'road') return buildRoad(state, pid, at, false);
    if (what === 'village') {
      if (!p.villagesLeft) return err('No villages left');
      if (!hasRes(p.res, COST.village)) return err('Not enough resources');
      if (!canVillage(state, pid, at, false)) return err('Can\'t build there');
      payRes(state, p, COST.village);
      state.buildings[at] = { owner: pid, type: 'village' };
      p.villagesLeft--;
      log(state, `${p.name} builds a village.`, { kind: 'build' });
      updateLongestRoad(state);
      return ok();
    }
    if (what === 'town') {
      if (!p.townsLeft) return err('No towns left');
      if (!hasRes(p.res, COST.town)) return err('Not enough resources');
      const b = state.buildings[at];
      if (!b || b.owner !== pid || b.type !== 'village') return err('Upgrade one of your villages');
      payRes(state, p, COST.town);
      b.type = 'town'; p.townsLeft--; p.villagesLeft++;
      log(state, `${p.name} upgrades to a town.`, { kind: 'build' });
      return ok();
    }
    if (what === 'card') {
      if (!state.deck.length) return err('No cards left');
      if (!hasRes(p.res, COST.card)) return err('Not enough resources');
      payRes(state, p, COST.card);
      const type = state.deck.pop();
      p.dev.push({ type, turn: state.turn });
      log(state, `${p.name} buys a fortune card.`, { kind: 'build', secretCard: type, pid });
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
    if (card === 'roadwork' && p.roadsLeft === 0) return err('No roads left');
    p.dev.splice(idx, 1);
    state.devPlayed = true;
    const name = DEV_INFO[card].name;
    if (card === 'militia') {
      p.knights++;
      log(state, `${p.name} plays ${name}.`, { kind: 'card' });
      updateLargestArmy(state, pid);
      state.returnPhase = state.phase;
      state.phase = 'bandit';
    } else if (card === 'roadwork') {
      log(state, `${p.name} plays ${name}.`, { kind: 'card' });
      state.roadBuilding = Math.min(2, p.roadsLeft);
      state.phase = 'roadwork';
      if (!legalRoads(state, pid).length) { state.phase = 'main'; state.roadBuilding = 0; }
    } else if (card === 'windfall') {
      p.res[res]++; state.bank[res]--; p.res[res2]++; state.bank[res2]--;
      log(state, `${p.name} plays ${name} for ${res} and ${res2}.`, { kind: 'card' });
    } else if (card === 'monopoly') {
      let total = 0;
      for (const q of state.players) if (q.id !== pid) { total += q.res[res]; p.res[res] += q.res[res]; q.res[res] = 0; }
      log(state, `${p.name} plays ${name} on ${res} and collects ${total}.`, { kind: 'card' });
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
    if (!RES.includes(give) || !RES.includes(get) || give === get) return err('Bad trade');
    const p = state.players[pid];
    const ratio = harborRatios(state, pid)[give];
    if (p.res[give] < ratio) return err(`Need ${ratio} ${give}`);
    if (state.bank[get] < 1) return err('Bank is out');
    p.res[give] -= ratio; state.bank[give] += ratio; p.res[get]++; state.bank[get]--;
    log(state, `${p.name} trades ${ratio} ${give} with the bank for 1 ${get}.`, { kind: 'trade' });
    return ok();
  },
  offerTrade(state, pid, { give, get, to }) {
    if (state.phase !== 'main' || !isTurn(state, pid)) return err('Not now');
    const p = state.players[pid];
    if (!give || !get || !sumRes(give) || !sumRes(get)) return err('Pick what to give and get');
    if (!hasRes(p.res, give)) return err('You don\'t have those');
    if (RES.some(k => (give[k] || 0) < 0 || (get[k] || 0) < 0)) return err('Bad trade');
    state.offer = { id: ++state.offerSeq, from: pid, give: clean(give), get: clean(get), to: Array.isArray(to) && to.length ? to : null, responses: {}, at: Date.now() };
    log(state, `${p.name} offers ${fmt(give)} for ${fmt(get)}.`, { kind: 'offer' });
    return ok();
  },
  respondTrade(state, pid, { id, accept }) {
    const o = state.offer;
    if (!o || o.id !== id || pid === o.from) return err('No such offer');
    if (o.to && !o.to.includes(pid)) return err('Not offered to you');
    if (accept && !hasRes(state.players[pid].res, o.get)) return err('You don\'t have those');
    o.responses[pid] = accept ? 'yes' : 'no';
    return ok();
  },
  confirmTrade(state, pid, { id, with: w }) {
    const o = state.offer;
    if (!o || o.id !== id || pid !== o.from) return err('No such offer');
    if (o.responses[w] !== 'yes') return err('They haven\'t accepted');
    const p = state.players[pid], q = state.players[w];
    if (!hasRes(p.res, o.give) || !hasRes(q.res, o.get)) { o.responses[w] = 'no'; return err('Someone no longer has the cards'); }
    for (const k of RES) {
      p.res[k] += (o.get[k] || 0) - (o.give[k] || 0);
      q.res[k] += (o.give[k] || 0) - (o.get[k] || 0);
    }
    log(state, `${p.name} trades ${fmt(o.give)} to ${q.name} for ${fmt(o.get)}.`, { kind: 'trade' });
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

function nextTurn(state) {
  const i = state.turnOrder.indexOf(state.current);
  state.current = state.turnOrder[(i + 1) % state.turnOrder.length];
  state.turn++;
  state.phase = 'roll'; state.rolled = false; state.devPlayed = false; state.dice = null; state.offer = null;
  state.botTurn = {};
  log(state, `${state.players[state.current].name}'s turn.`, { kind: 'turn' });
}

function buildRoad(state, pid, edge, free) {
  const p = state.players[pid];
  if (free) {
    if (state.phase !== 'roadwork' || !isTurn(state, pid)) return err('Not now');
  }
  if (!p.roadsLeft) return err('No roads left');
  if (!free && !hasRes(p.res, COST.road)) return err('Not enough resources');
  if (!canRoad(state, pid, edge)) return err('Road must connect to your network');
  if (!free) payRes(state, p, COST.road);
  state.roads[edge] = pid; p.roadsLeft--;
  log(state, `${p.name} builds a road.`, { kind: 'build' });
  updateLongestRoad(state);
  if (free) {
    state.roadBuilding--;
    if (state.roadBuilding <= 0 || !p.roadsLeft || !legalRoads(state, pid).length) { state.phase = 'main'; state.roadBuilding = 0; }
  }
  return ok();
}

function clean(r) { const o = {}; for (const k of RES) if (r[k] > 0) o[k] = r[k] | 0; return o; }
export function fmt(r) { return RES.filter(k => r[k]).map(k => `${r[k]} ${k}`).join(' + ') || 'nothing'; }

// What a given player is allowed to see.
export function viewFor(state, pid) {
  const v = JSON.parse(JSON.stringify(state));
  delete v.rng; delete v.seed;
  v.deckCount = v.deck.length; delete v.deck;
  v.players.forEach(p => {
    p.resCount = sumRes(p.res);
    p.devCount = p.dev.length;
    p.vp = visibleVP(state, p.id);
    if (p.id !== pid && state.phase !== 'over') { p.res = null; p.dev = null; }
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
