// Ten player profiles, each playing N games against a mix of the others, hunting for glitches.
// node test/profiles.mjs [gamesPerProfile=150] [--only=name] [--seed=1]
// Checks every step: no exceptions, cards/commodities conserved, nothing negative, piece limits,
// the game always has someone to act, games finish, every player's view builds and hides others' hands,
// log entries point at real things (the app draws them), and the board renders.
import * as E from '../js/engine.js';
import { needsBotAction } from '../js/ai.js';
import { RES, VOYAGE_PRESETS, PRESETS } from '../js/board.js';
import { renderBoard } from '../js/render.js';

const N = +(process.argv[2] || 150);
const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
const SEED0 = +((process.argv.find(a => a.startsWith('--seed=')) || '--seed=1').slice(7));
const WK = ['yarn', 'parchment', 'steel'];

let rs = 12345;
const rnd = () => { rs = (rs * 1103515245 + 12345) & 0x7fffffff; return rs / 0x7fffffff; };
const pick = a => a[Math.floor(rnd() * a.length)];
const rint = n => Math.floor(rnd() * n);
const resBag = (keys, max) => { const o = {}; for (const k of keys) if (rnd() < 0.35) o[k] = 1 + rint(max); return o; };

// ---- profiles: each takes the stock bot decision and may swap in its own move ----
const PROFILES = {
  steady: { tier: 'medium', note: 'plays the stock medium bot' },
  shark: { tier: 'hard', note: 'stock hard bot: targets the leader, trades hard' },
  novice: { tier: 'easy', note: 'stock easy bot: random-ish, misses builds' },
  trader: { tier: 'medium', note: 'floods the table with odd trade offers and counter-offers, commodities included',
    wrap(s, pid, a) {
      if (s.phase === 'main' && s.current === pid && !s.offer && rnd() < 0.35) {
        const keys = E.tradeKeys(s), p = s.players[pid];
        const give = {}; for (const k of keys) { const have = RES.includes(k) ? p.res[k] : (p.wares ? p.wares[k] : 0); if (have && rnd() < 0.4) give[k] = 1 + rint(have); }
        const get = resBag(keys, 3);
        const to = rnd() < 0.3 ? [pick(s.players.filter(q => q.id !== pid)).id] : undefined;
        return { type: 'offerTrade', give, get, to };
      }
      if (s.offer && s.offer.from !== pid && a && a.type === 'respondTrade' && rnd() < 0.4) {
        const keys = E.tradeKeys(s);
        return { type: 'respondTrade', id: s.offer.id, accept: true, give: resBag(keys, 2), get: resBag(keys, 2) };
      }
      if (s.offer && s.offer.from === pid && rnd() < 0.5) {
        const yes = Object.entries(s.offer.responses).filter(([, r]) => r.a === 'yes');
        if (yes.length) return { type: 'confirmTrade', id: s.offer.id, with: +pick(yes)[0] };
      }
      return a;
    } },
  bully: { tier: 'hard', note: 'always robs the leader, plays attack cards first',
    wrap(s, pid, a) {
      if (s.phase === 'bandit' && s.current === pid) {
        const lead = s.players.filter(q => q.id !== pid).sort((x, y) => E.visibleVP(s, y.id) - E.visibleVP(s, x.id))[0];
        const hexes = s.board.hexes.filter(h => E.banditAllowed(s, pid, h.id) && h.vertices.some(v => s.buildings[v] && s.buildings[v].owner === lead.id));
        if (hexes.length) { const h = pick(hexes); const t = E.stealTargets(s, pid, h.id); return { type: 'moveBandit', hex: h.id, target: t.includes(lead.id) ? lead.id : t[0] }; }
      }
      return a;
    } },
  hoarder: { tier: 'medium', note: 'sits on cards until 9+, declines trades (lots of discards)',
    wrap(s, pid, a) {
      const p = s.players[pid];
      if (s.phase === 'main' && s.current === pid && a && a.type === 'build' && E.handSize(s, p) < 9) return { type: 'endTurn' };
      if (a && a.type === 'respondTrade') return { type: 'respondTrade', id: a.id, accept: false };
      if (a && a.type === 'offerTrade') return { type: 'endTurn' };
      return a;
    } },
  sailor: { tier: 'medium', note: 'ships first, sails a loose ship every turn it can',
    wrap(s, pid, a) {
      if (!s.options.voyages || s.phase !== 'main' || s.current !== pid || s.offer) return a;
      const mv = E.movableShips(s, pid);
      if (mv.length && rnd() < 0.6) { const from = pick(mv); const to = E.shipMoveTargets(s, pid, from); if (to.length) return { type: 'moveShip', from, to: pick(to) }; }
      const ls = E.legalShips(s, pid);
      if (ls.length && E.sumRes(s.players[pid].res) && s.players[pid].res.timber && s.players[pid].res.wool && rnd() < 0.7) return { type: 'build', what: 'ship', at: pick(ls) };
      return a;
    } },
  knightlord: { tier: 'hard', note: 'Towns & Knights: knights everywhere, activates, promotes, moves and chases',
    wrap(s, pid, a) {
      if (!E.isTK(s) || s.phase !== 'main' || s.current !== pid || s.offer) return a;
      const mine = Object.entries(s.wardens || {}).filter(([, w]) => w.owner === pid);
      const r = rnd();
      if (r < 0.25) { const sp = E.legalWardenSpots(s, pid); if (sp.length) return { type: 'build', what: 'warden', at: pick(sp) }; }
      if (r < 0.4 && mine.length) { const [v] = pick(mine); return { type: 'build', what: pick(['rally', 'promote']), at: +v }; }
      if (r < 0.55 && mine.length) { const [v, w] = pick(mine); if (E.canKnightAct(s, w)) { const t = E.knightMoveTargets(s, pid, +v); if (t.length) return { type: 'moveKnight', from: +v, to: pick(t) }; } }
      if (r < 0.62) { const ch = E.chaseTargets(s, pid); if (ch.length) return { type: 'chaseBandit', at: pick(ch) }; }
      return a;
    } },
  cardshark: { tier: 'medium', note: 'buys every card it can and plays them at once with random picks',
    wrap(s, pid, a) {
      if (s.current !== pid || !['main', 'roll'].includes(s.phase) || s.offer) return a;
      const p = s.players[pid];
      if (E.isTK(s)) {
        if (p.prog && p.prog.length && rnd() < 0.5) {
          const c = pick(p.prog), card = c.type || c;
          const others = s.players.filter(q => q.id !== pid).map(q => q.id);
          return { type: 'playProg', card, res: pick(RES), res2: pick(RES), ware: pick(WK), target: pick(others), dice: [1 + rint(6), 1 + rint(6)] };
        }
        return a;
      }
      if (s.phase === 'main' && E.sumRes(p.res) >= 3 && p.res.wool && p.res.grain && p.res.ore && rnd() < 0.8) return { type: 'build', what: 'card' };
      const ready = p.dev.filter(d => d.turn < s.turn && d.type !== 'landmark');
      if (ready.length && !s.devPlayed && rnd() < 0.7) return { type: 'playCard', card: pick(ready).type, res: pick(RES), res2: pick(RES) };
      return a;
    } },
  chaos: { tier: 'medium', note: 'breaker: 30% of moves are random, malformed or out-of-turn actions from any seat',
    chaos: true },
  exploiter: { tier: 'medium', note: 'breaker: tries rule-bending moves that look legal (free builds, double cards, self-trades, bad discards)',
    exploit: true },
  impostor: { tier: 'medium', note: 'breaker: acts for other seats, replays old offers, moves in the wrong phase',
    impostor: true },
};

const ACT_TYPES = ['playProg', 'pickTarget', 'cancelPick', 'trimProg', 'activateKnight', 'moveKnight', 'placeVillage', 'placeShip', 'placeRoad', 'roll', 'discard', 'pickGold', 'moveBandit', 'stormFort', 'chaseBandit', 'moveShip', 'build', 'playCard', 'endRoadwork', 'bankTrade', 'offerTrade', 'respondTrade', 'confirmTrade', 'cancelTrade', 'endTurn', 'reveal', 'rescueCheck', 'nonsense'];
const WHATS = ['road', 'ship', 'village', 'town', 'card', 'warden', 'rally', 'promote', 'hall', 'wall', 'knight', 'caravan', 'coinbuy', 'light', 'swift', 'bridge', 'bogus'];
const junkNum = () => pick([0, 1, 5, 17, -1, 9999, 2.5, NaN, null, undefined, '3', 'x']);
function chaosAction(s) {
  const t = pick(ACT_TYPES), keys = [...RES, ...WK, 'gold', '__proto__'];
  const bag = () => { const o = {}; for (let i = 0; i < 1 + rint(3); i++) o[pick(keys)] = pick([1, 2, -1, 0, 3.5, 99, NaN]); return o; };
  return { type: t, what: pick(WHATS), at: junkNum(), hex: junkNum(), v: junkNum(), e: junkNum(), vertex: junkNum(), edge: junkNum(), from: junkNum(), to: rnd() < 0.5 ? junkNum() : [junkNum()], target: junkNum(), id: rnd() < 0.5 ? (s.offer && s.offer.id) : junkNum(),
    accept: rnd() < 0.5, give: bag(), get: bag(), cards: bag(), res: pick(keys), res2: pick(keys), ware: pick(keys), card: pick([...Object.keys(E.PROG), 'militia', 'windfall', 'monopoly', 'roadwork', 'landmark', 'nope']), dice: [junkNum(), junkNum()], with: junkNum(), take: [junkNum(), junkNum()], picks: [junkNum()] };
}

// Moves a cheater would try. Each one must be refused (we check the cost was really paid when it isn't).
function exploitAction(s, pid) {
  const p = s.players[pid], others = s.players.filter(q => q.id !== pid).map(q => q.id);
  const anyV = rint(s.board.vertices.length), anyE = rint(s.board.edges.length), anyH = rint(s.board.hexes.length);
  const opts = [
    () => ({ type: 'build', what: 'village', at: pick(E.legalVillages(s, pid, false).concat([anyV])) }),
    () => ({ type: 'build', what: 'town', at: pick(Object.keys(s.buildings).map(Number)) }),
    () => ({ type: 'build', what: 'road', at: pick(E.legalRoads(s, pid).concat([anyE])) }),
    () => ({ type: 'build', what: 'ship', at: anyE }),
    () => ({ type: 'build', what: 'card' }),
    () => ({ type: 'playCard', card: pick(['militia', 'windfall', 'monopoly', 'roadwork', 'landmark']), res: pick(RES), res2: pick(RES) }),
    () => ({ type: 'moveBandit', hex: s.bandit, target: pick(others) }),
    () => ({ type: 'moveBandit', hex: anyH, target: pid }),
    () => ({ type: 'offerTrade', give: { timber: 1 }, get: { timber: 1 } }),
    () => ({ type: 'offerTrade', give: { ore: 50 }, get: { wool: 1 } }),
    () => ({ type: 'offerTrade', give: {}, get: { wool: 3 }, to: [pid] }),
    () => s.offer ? { type: 'respondTrade', id: s.offer.id, accept: true } : { type: 'endTurn' },
    () => s.offer ? { type: 'confirmTrade', id: s.offer.id, with: pick(others) } : { type: 'roll' },
    () => s.offer ? { type: 'confirmTrade', id: s.offer.id, with: pid } : { type: 'roll' },
    () => ({ type: 'bankTrade', give: pick(RES), get: pick(RES) }),
    () => ({ type: 'bankTrade', give: pick(RES), get: pick(RES), n: 9 }),
    () => ({ type: 'discard', cards: { timber: -3, ore: 5 } }),
    () => ({ type: 'discard', cards: {} }),
    () => ({ type: 'pickGold', res: { timber: 5 } }),
    () => ({ type: 'pickGold', picks: ['timber', 'timber', 'timber'] }),
    () => ({ type: 'roll' }),
    () => ({ type: 'endTurn' }),
    () => ({ type: 'moveShip', from: pick(Object.keys(s.ships || {}).map(Number).concat([anyE])), to: anyE }),
    () => ({ type: 'build', what: 'warden', at: anyV }),
    () => ({ type: 'build', what: 'promote', at: anyV }),
    () => ({ type: 'build', what: 'hall', at: pick(['market', 'guard', 'scholar', 'nope']) }),
    () => ({ type: 'build', what: 'wall', at: anyV }),
    () => ({ type: 'activateKnight', at: anyV }),
    () => ({ type: 'moveKnight', from: anyV, to: rint(s.board.vertices.length) }),
    () => ({ type: 'playProg', card: pick(Object.keys(E.PROG)), target: pick(others.concat([pid])), res: pick(RES), res2: pick(RES), ware: pick(WK), dice: [6, 6] }),
    () => ({ type: 'pickTarget', id: rint(60), take: [0, 0, 0] }),
    () => ({ type: 'trimProg', idx: 99 }),
    () => ({ type: 'stormFort', at: anyV }),
    () => ({ type: 'chaseBandit', at: anyV }),
  ];
  return pick(opts)();
}
const handTotal = s => s.players.reduce((a, p) => a + E.handSize(s, p), 0);
const boardPieces = s => Object.keys(s.buildings).length * 10 + Object.values(s.buildings).filter(b => b.type === 'town').length + Object.keys(s.roads).length + Object.keys(s.ships || {}).length + Object.keys(s.wardens || {}).length;

// ---- invariants ----
const issues = new Map(); // key -> { n, example }
function issue(key, ex) { const r = issues.get(key) || { n: 0, ex }; r.n++; issues.set(key, r); }
function checkState(s, ctx) {
  const n = s.players.length, bank0 = s.options.bank || (n >= 5 ? 24 : 19);
  for (const k of RES) {
    const tot = s.bank[k] + s.players.reduce((a, p) => a + p.res[k], 0);
    if (tot !== (s.bankTotal || bank0)) { if (!s.__bankWarn) issue(`resource count drifted (${k})`, `${ctx} total ${tot}`); s.__bankWarn = 1; }
    if (s.bank[k] < 0) issue(`bank below zero (${k})`, ctx);
    for (const p of s.players) if (p.res[k] < 0 || !Number.isInteger(p.res[k])) issue(`bad hand count (${k})`, `${ctx} ${p.name}=${p.res[k]}`);
  }
  for (const p of s.players) {
    if (p.wares) for (const k of WK) if (p.wares[k] < 0 || !Number.isInteger(p.wares[k])) issue(`bad commodity count (${k})`, `${ctx} ${p.name}=${p.wares[k]}`);
    const cnt = t => Object.values(s.buildings).filter(b => b.owner === p.id && b.type === t).length;
    // Towns & Knights: a sacked town drops back to a village even with no village pieces left, so count both together there
    if (E.isTK(s) ? cnt('village') + cnt('town') > 9 : cnt('village') > 5) issue('more than 5 villages', `${ctx} v=${cnt('village')} t=${cnt('town')} left=${p.villagesLeft}/${p.townsLeft} ${p.name}`);
    if (cnt('town') > 4) issue('more than 4 towns', ctx);
    if (Object.values(s.roads).filter(o => o === p.id).length > 15) issue('more than 15 roads', ctx);
    if (Object.values(s.ships || {}).filter(o => o === p.id).length > 15) issue('more than 15 ships', ctx);
    if (s.wardens && Object.values(s.wardens).filter(w => w.owner === p.id).length > E.WARDEN_MAX) issue('too many knights', ctx);
    if (p.prog && p.prog.length > E.PROG_LIMIT + 1) issue('progress hand over limit', `${ctx} ${p.prog.length}`);
  }
  for (const [e, o] of Object.entries(s.roads)) if (s.ships && s.ships[e] !== undefined) issue('road and ship on one edge', ctx);
  if (s.bandit !== undefined && s.bandit !== null && !s.board.hexes[s.bandit]) issue('bandit off the board', ctx);
  if (!s.players[s.current]) issue('current player missing', ctx);
}
function checkLog(s, from, ctx) {
  const B = s.board, P = s.players.length;
  for (const e of s.log.slice(from)) {
    if (typeof e.t !== 'string' || !e.t || /undefined|NaN|\[object/.test(e.t)) issue('garbled log text', `${ctx}: ${e.t}`);
    for (const f of ['pid', 'from', 'to']) if (e[f] !== undefined && !(Number.isInteger(e[f]) && e[f] >= 0 && e[f] < P)) issue(`log ${f} not a player`, `${ctx}: ${JSON.stringify(e).slice(0, 160)}`);
    if (e.v !== undefined && !B.vertices[e.v]) issue('log corner off the board', ctx);
    if (e.e !== undefined && !B.edges[e.e]) issue('log edge off the board', ctx);
    if (e.hex !== undefined && !B.hexes[e.hex]) issue('log tile off the board', ctx);
    if (e.kind === 'steal' && e.secret && !(RES.includes(e.secret) || WK.includes(e.secret) || E.PROG[e.secret])) issue('steal of unknown card type', `${ctx}: ${e.secret}`);
    if (e.kind === 'roll' && (!Array.isArray(e.dice) || e.dice.some(d => !(d >= 1 && d <= 6)))) issue('bad dice in log', ctx);
  }
}
function checkViews(s, ctx, render) {
  const over = s.phase === 'over';
  for (const p of s.players) {
    let v;
    try { v = E.viewFor(s, p.id); } catch (err) { issue('viewFor crashed', `${ctx} ${err.message}`); continue; }
    for (const q of v.players) if (!over && q.id !== p.id && !(s.pick && s.pick.kind === 'hand' && s.pick.pid === p.id && s.pick.target === q.id)) {
      if (q.res && E.sumRes(q.res) > 0) issue('view shows another player\'s hand', ctx);
      if (q.prog && q.prog.length && !(s.pick && s.pick.pid === p.id)) issue('view shows another player\'s progress cards', ctx);
    }
    if (render && p.id === s.current) { try { renderBoard(v, { fit: null }); } catch (err) { issue('board render crashed', `${ctx} ${err.message}`); } }
  }
}

// ---- game setups rotate through every mode and expansion ----
function setup(g, profile, others) {
  const n = 2 + (g % 5);
  const mode = g % 2 ? 'voyages' : 'classic';
  const plist = (mode === 'voyages' ? VOYAGE_PRESETS : PRESETS)[n >= 5 ? 'extended' : 'standard'];
  const seats = [profile, ...Array.from({ length: n - 1 }, (_, i) => others[(g + i) % others.length])];
  const players = seats.map((pr, i) => ({ name: pr + i, color: E.COLORS[i].hex, kind: 'bot', difficulty: PROFILES[pr].tier }));
  const usePreset = g % 3 !== 2;
  const opts = { players, seed: SEED0 * 100000 + g * 37 + profile.length, mode, mapMode: usePreset ? 'preset' : (g % 6 === 2 ? 'wild' : 'balanced'), presetId: usePreset ? plist[g % plist.length].id : null,
    friendlyBandit: g % 4 === 0, wardens: g % 3 !== 2, caravans: g % 5 === 3, fleets: mode === 'voyages' && g % 4 === 1, isles: mode === 'voyages' && g % 4 === 3, extraBuild: n >= 5 && g % 2 === 0 };
  return { s: E.createGame(opts), seats, opts };
}

const results = {}; const acceptedFree = {};
const names = ONLY ? [ONLY] : Object.keys(PROFILES);
const t0 = Date.now();
for (const name of names) {
  const r = results[name] = { games: 0, finished: 0, wins: 0, stalls: 0, crashes: 0, capped: 0, steps: 0, rejected: 0, fuzz: 0, fuzzOk: 0 };
  const others = Object.keys(PROFILES).filter(x => x !== name);
  for (let g = +(process.env.G0 || 0); g < N; g++) {
    rs = (SEED0 * 7919 + g * 104729 + name.length * 31) & 0x7fffffff || 1;
    let st;
    try { st = setup(g, name, others); } catch (err) { issue('createGame crashed', `${name} g${g} ${err.message}`); r.crashes++; continue; }
    const { s, seats, opts } = st; r.games++;
    const ctxBase = `${name} g${g} n=${seats.length} ${opts.mode}${opts.wardens ? '+TK' : ''}${opts.caravans ? '+car' : ''}${opts.fleets ? '+fleets' : ''}${opts.isles ? '+isles' : ''} ${opts.presetId || opts.mapMode}`;
    s.bankTotal = s.bank.timber + s.players.reduce((a, p) => a + p.res.timber, 0);
    let steps = 0, rejects = 0, lastLog = 0;
    const CAP = 30000;
    while (s.phase !== 'over' && steps < CAP) {
      steps++;
      const ctx = `${ctxBase} step ${steps} turn ${s.turn} ${s.phase}`;
      let nb;
      try { nb = needsBotAction(s); } catch (err) { issue('bot decision crashed', `${ctx} ${err.message} ${err.stack.split('\n')[1]}`); r.crashes++; break; }
      if (!nb) { issue('nobody can act (stall)', `${ctx} pending=${JSON.stringify(E.pendingActors(s))}`); r.stalls++; break; }
      let [pid, a] = nb;
      if (!a) { issue('bot has no move (stall)', `${ctx} pid ${pid} offer=${JSON.stringify(s.offer)}`); r.stalls++; break; }
      const prof = PROFILES[seats[pid]];
      if (prof.wrap) { try { a = prof.wrap(s, pid, a) || a; } catch (err) { issue('profile helper crashed (test bug)', `${ctx} ${err.message}`); } }
      if ((prof.exploit || prof.impostor) && rnd() < 0.3) {
        // exploiter cheats on its own seat; impostor acts as a random other seat, in whatever phase it is
        const who = prof.impostor ? pick(s.players.map(q => q.id)) : pid;
        const ca = prof.impostor && rnd() < 0.5 ? (rnd() < 0.5 ? nb[1] : exploitAction(s, who)) : exploitAction(s, who);
        const before = { phase: s.phase, cur: s.current, hands: s.players.map(q => E.handSize(s, q)), pieces: boardPieces(s), bank: E.sumRes(s.bank), vp: s.players.map(q => E.totalVP(s, q.id)) };
        r.fuzz++;
        let res;
        try { res = E.apply(s, who, ca); } catch (err) { issue('engine threw on a cheat move', `${ctx} ${ca.type}/${ca.what}: ${err.message}`); r.crashes++; break; }
        if (res && res.ok) {
          r.fuzzOk++;
          const key = `${ca.type}${ca.what ? '/' + ca.what : ''}${ca.card ? '/' + ca.card : ''}`;
          const legitTurn = who === s.current || who === before.cur || ['respondTrade', 'discard', 'pickGold'].includes(ca.type);
          if (!legitTurn && !(before.phase === 'extra')) issue('cheat accepted: acted out of turn', `${ctx} seat ${who} (current ${before.cur}) ${key}`);
          // a build that added a piece without any cards leaving a hand is free stuff
          const spent = before.hands.reduce((a, b) => a + b, 0) - handTotal(s);
          if (ca.type === 'build' && ['village', 'town', 'road', 'ship', 'card'].includes(ca.what) && spent <= 0 && !(s.players[who].freeRoads || s.phase === 'roadwork' || before.phase === 'roadwork')) acceptedFree[key] = (acceptedFree[key] || 0) + 1;
          if (ca.type === 'moveBandit' && ca.hex === s.bandit && before.phase === 'bandit' && s.board.hexes[ca.hex] && s.bandit === ca.hex && ca.hex === before.banditWas) issue('cheat accepted: bandit stayed put', ctx);
          (r.acc = r.acc || {})[key] = (r.acc[key] || 0) + 1;
        }
        checkState(s, ctx + ` after cheat ${ca.type}`);
        continue;
      }
      if (prof.chaos && rnd() < 0.3) {
        const ca = chaosAction(s), who = rnd() < 0.5 ? pid : rint(seats.length);
        const snap = JSON.stringify({ res: s.players.map(p => p.res), bank: s.bank });
        r.fuzz++;
        try { const res = E.apply(s, who, ca); if (res && res.ok) r.fuzzOk++; }
        catch (err) { issue('engine threw on a bad action', `${ctx} ${ca.type}/${ca.what}: ${err.message} ${err.stack.split('\n')[1]}`); r.crashes++; break; }
        checkState(s, ctx + ` after fuzz ${ca.type}`);
        if (s.phase === 'over') break;
        // a weird action must never strand the game: the next loop iteration re-checks who can act
        continue;
      }
      let res;
      try { res = E.apply(s, pid, a); } catch (err) { issue('engine threw', `${ctx} ${JSON.stringify(a).slice(0, 120)}: ${err.message} ${err.stack.split('\n')[1]}`); r.crashes++; break; }
      if (!res.ok) {
        rejects++; r.rejected++;
        if (!prof.wrap) issue(`stock bot move refused: ${res.error}`, `${ctx} ${JSON.stringify(a).slice(0, 140)}`);
        // profile moves may be refused; fall back to the stock bot, then to ending the turn
        if (prof.wrap && nb[1] !== a) { try { res = E.apply(s, pid, nb[1]); } catch (err) { issue('engine threw', `${ctx} ${err.message}`); r.crashes++; break; } if (!res.ok) issue(`stock bot move refused: ${res.error}`, `${ctx} ${JSON.stringify(nb[1]).slice(0, 140)}`); }
        if (!res.ok) {
          // same fallback as the app's bot loop
          if (s.offer && a.type === 'respondTrade') E.apply(s, pid, { type: 'respondTrade', id: s.offer.id, accept: false });
          else if ((s.phase === 'main' && s.current === pid) || s.phase === 'extra') E.apply(s, pid, s.offer && s.offer.from === pid ? { type: 'cancelTrade' } : { type: 'endTurn' });
          else if (false) E.apply(s, pid, { type: 'respondTrade', id: s.offer.id, accept: false });
          if (rejects > 400) { issue('game stuck on refused moves', `${ctx} ${s.phase === 'setup' ? `setup lastV=${s.setup.lastVertex} roads=${E.legalRoads(s, pid, s.setup.lastVertex).length} ships=${E.legalShips(s, pid).filter(e => s.board.edges[e].v.includes(s.setup.lastVertex)).length} vhexes=${s.board.vertices[s.setup.lastVertex].hexes.map(h => s.board.hexes[h].terrain)} edges=${JSON.stringify(s.board.vertices[s.setup.lastVertex].edges.map(e => [e, s.roads[e], s.ships[e], s.board.edges[e].hexes, E.canShip(s, pid, e), E.canRoad(s, pid, e, s.setup.lastVertex), s.board.edges[e].v]))} stepNow=${s.setup.step} land=${JSON.stringify([0,9,10].map(h => [h, s.board.hexes[h].terrain, E.landHex(s, h)]))} fromV=${typeof s.setup.lastVertex} cur=${s.current} raider=${s.raider} bld=${JSON.stringify(s.buildings[s.setup.lastVertex])} pid=${pid}` : ''} last ${JSON.stringify(a).slice(0,120)} -> ${res.error} | stock ${JSON.stringify(nb[1]).slice(0,120)}`); r.stalls++; break; }
        }
      }
      checkState(s, ctx);
      if (s.log.length < lastLog) lastLog = 0;
      checkLog(s, lastLog, ctx); lastLog = s.log.length;
      if (steps % 40 === 0 || s.phase === 'over') checkViews(s, ctx, steps % 200 === 0);
    }
    r.steps += steps;
    if (s.phase === 'over') { r.finished++; if (s.winner === 0 || (s.players[0] && E.totalVP(s, 0) >= s.options.vpToWin)) r.wins++; checkViews(s, ctxBase + ' end', true); }
    else if (steps >= CAP) { issue('game never ended (step cap)', `${ctxBase} turn ${s.turn} phase ${s.phase} vp ${s.players.map(p => E.totalVP(s, p.id)).join('/')}`); r.capped++; }
  }
  process.stderr.write(`${name}: ${JSON.stringify(r)}\n`);
}
console.log('\n== per profile ==');
for (const [k, r] of Object.entries(results)) console.log(k.padEnd(11), `games ${r.games}  finished ${r.finished}  seat-0 wins ${r.wins}  stalls ${r.stalls}  crashes ${r.crashes}  never-ended ${r.capped}  refused ${r.rejected}${r.fuzz ? `  fuzz ${r.fuzz} (${r.fuzzOk} accepted)` : ''}  avg steps ${Math.round(r.steps / Math.max(1, r.games))}`);
console.log('\n== cheat moves the engine accepted (should all be legal moves made at the right time) ==');
for (const [k, r] of Object.entries(results)) if (r.acc) console.log(k.padEnd(11), JSON.stringify(r.acc));
console.log('free builds (no cards spent):', JSON.stringify(acceptedFree));
console.log('\n== issues ==');
if (!issues.size) console.log('none');
for (const [k, v] of [...issues.entries()].sort((a, b) => b[1].n - a[1].n)) console.log(`${String(v.n).padStart(6)}  ${k}\n        e.g. ${v.ex}`);
console.log(`\n${Object.values(results).reduce((a, r) => a + r.games, 0)} games in ${Math.round((Date.now() - t0) / 1000)}s`);
