// Headless bot-vs-bot simulation: node test/sim.mjs [games]
import { createGame, apply, totalVP, sumRes, pendingActors } from '../js/engine.js';
import { needsBotAction } from '../js/ai.js';
import { RES, MAPS, PRESETS, VOYAGE_PRESETS, generateBoard } from '../js/board.js';

const N = +(process.argv[2] || 60);
let fails = 0;
const wins = { easy: 0, medium: 0, hard: 0 }; const stats = { ships: 0, charters: 0, gold: 0, trades: 0, reveals: 0, botOffers: 0 };
const turns = [];

// preset sanity
for (const [type, list] of Object.entries(PRESETS)) for (const pr of list) {
  const b = generateBoard({ mapType: type, mode: 'preset', presetId: pr.id, seed: 1 });
  const cnt = {}; b.hexes.forEach(h => cnt[h.terrain] = (cnt[h.terrain] || 0) + 1);
  for (const [k, c] of Object.entries(MAPS[type].terrain)) if (cnt[k] !== c) { console.log('PRESET terrain mismatch', type, pr.id, k, cnt[k], c); fails++; }
  if (b.hexes.some(h => h.terrain !== 'desert' && !h.token)) { console.log('PRESET token missing', type, pr.id); fails++; }
  const tok = b.hexes.filter(h => h.token).map(h => h.token).sort((a, c) => a - c).join();
  if (tok !== MAPS[type].tokens.slice().sort((a, c) => a - c).join()) { console.log('PRESET token set mismatch', type, pr.id); fails++; }
  for (const h of b.hexes) if ([6, 8].includes(h.token)) for (const n of h.neighbors) if ([6, 8].includes(b.hexes[n].token)) { console.log('PRESET red adjacency', type, pr.id, h.id, n); fails++; }
  if (b.harbors.length !== MAPS[type].harbors.length) { console.log('harbor count', type); fails++; }
}
for (const t of ['standard', 'extended']) {
  const b = generateBoard({ mapType: t, seed: 5 });
  console.log(t, 'hexes', b.hexes.length, 'vertices', b.vertices.length, 'edges', b.edges.length, 'harbors', b.harbors.length);
}

const WONLY = process.argv.includes('--wardens'), CONLY = process.argv.includes('--caravans'), FONLY = process.argv.includes('--fleets'), IONLY = process.argv.includes('--isles');
for (let g = 0; g < N; g++) {
  const n = 2 + (g % 5);
  const diffs = ['easy', 'medium', 'hard'];
  const players = Array.from({ length: n }, (_, i) => ({ name: 'Bot' + i, color: 'c' + i, kind: 'bot', difficulty: diffs[(i + g) % 3] }));
  const mode = FONLY || IONLY || g % 2 ? 'voyages' : 'classic';
  const plist = (mode === 'voyages' ? VOYAGE_PRESETS : PRESETS)[n >= 5 ? 'extended' : 'standard'];
  const usePreset = g % 3 !== 2;
  const s = createGame({ players, seed: 1000 + g, mode, mapMode: usePreset ? 'preset' : (g % 6 === 2 ? 'wild' : 'balanced'), presetId: usePreset ? plist[g % plist.length].id : null, friendlyBandit: g % 4 === 0, wardens: WONLY || g % 3 === 1, caravans: CONLY || g % 4 === 3, fleets: FONLY || g % 3 === 0, isles: IONLY || g % 2 === 1 });
  let steps = 0, stuck = 0;
  while (s.phase !== 'over' && steps < 20000) {
    steps++;
    const r = needsBotAction(s);
    if (!r) { console.log('no bot action', s.phase, pendingActors(s)); fails++; break; }
    const [pid, act] = r;
    if (!act) { console.log('null action', s.phase, pid, JSON.stringify(s.offer)); fails++; break; }
    if (act.type === 'offerTrade') stats.botOffers++;
    if (act.type === 'confirmTrade') stats.trades++;
    if (act.type === 'pickGold') stats.gold++;
    const res = apply(s, pid, act);
    if (!res.ok) {
      stuck++;
      if (s.options.wardens && ['chaseBandit'].includes(act.type) || act.what && ['warden','rally','promote','hall','caravan','coinbuy','road'].includes(act.what)) { stats.wardenErr = (stats.wardenErr || 0) + 1; if (stats.wardenErr < 4) console.log('warden err', JSON.stringify(act), res.error); }
      if (stuck > 5) { console.log('stuck', g, s.phase, JSON.stringify(act), res.error); fails++; break; }
      // fallback
      if (s.phase === 'main') apply(s, pid, { type: 'endTurn' });
    } else stuck = 0;
    // invariants
    for (const k of RES) {
      const tot = s.bank[k] + s.players.reduce((a, p) => a + p.res[k], 0);
      const spec = n >= 5 ? 24 : 19;
      if (tot !== spec || s.bank[k] < 0 || s.players.some(p => p.res[k] < 0)) { console.log('resource invariant broken', g, k, tot); fails++; steps = 1e9; break; }
    }
  }
  if (s.phase !== 'over') { console.log('game', g, 'did not finish', s.phase, 'turn', s.turn, s.players.map(p => totalVP(s, p.id))); fails++; continue; }
  wins[s.players[s.winner].difficulty]++;
  stats.ships += Object.keys(s.ships).length; stats.charters += s.players.reduce((a, p) => a + p.charters.length, 0);
  stats.reveals += s.boardVer;
  if (s.options.isles) {
    stats.iGames = (stats.iGames || 0) + 1;
    stats.cloth = (stats.cloth || 0) + s.players.reduce((a, p) => a + p.cloth, 0);
    stats.fortsTaken = (stats.fortsTaken || 0) + s.players.reduce((a, p) => a + p.fortsTaken, 0);
    stats.lights = (stats.lights || 0) + s.players.filter(p => p.light >= 4).length;
    stats.lightStages = (stats.lightStages || 0) + s.players.reduce((a, p) => a + p.light, 0);
  }
  if (s.options.fleets) {
    stats.fGames = (stats.fGames || 0) + 1;
    stats.rescues = (stats.rescues || 0) + s.players.reduce((a, p) => a + p.rescues, 0);
    stats.castawaysLeft = (stats.castawaysLeft || 0) + s.castaways.length;
    stats.carto = (stats.carto || 0) + (s.cartographer !== null ? 1 : 0);
    stats.swift = (stats.swift || 0) + s.players.filter(p => p.swift).length;
  }
  if (s.options.caravans) {
    stats.cGames = (stats.cGames || 0) + 1;
    stats.camels = (stats.camels || 0) + s.camels.length;
    stats.river = (stats.river || 0) + s.rivers.length;
    stats.bridges = (stats.bridges || 0) + s.rivers.filter(e => s.roads[e] !== undefined).length;
    stats.coinsLeft = (stats.coinsLeft || 0) + s.players.reduce((a, p) => a + p.coins, 0);
    stats.purse = (stats.purse || 0) + (s.purse !== null ? 1 : 0);
    stats.cmaster = (stats.cmaster || 0) + (s.caravanMaster !== null ? 1 : 0);
    stats.cTurns = (stats.cTurns || 0) + s.turn;
  }
  if (s.options.wardens) {
    stats.wGames = (stats.wGames || 0) + 1;
    stats.wardens = (stats.wardens || 0) + Object.keys(s.wardens).length;
    stats.raids = (stats.raids || 0) + (s.raid.count || 0); stats.raidsLost = (stats.raidsLost || 0) + (s.raid.lost || 0);
    stats.shields = (stats.shields || 0) + s.players.reduce((a, p) => a + p.shields, 0);
    stats.hallCharters = (stats.hallCharters || 0) + Object.values(s.hallCharter).filter(x => x !== null).length;
    stats.walls = (stats.walls || 0) + Object.values(s.buildings).filter(b => b.wall).length; stats.hallLvls = (stats.hallLvls || 0) + s.players.reduce((a, q) => a + q.halls.market + q.halls.scholar + q.halls.guard, 0); stats.waresLeft = (stats.waresLeft || 0) + s.players.reduce((a, q) => a + q.wares.yarn + q.wares.parchment + q.wares.steel, 0);
    stats.wTurns = (stats.wTurns || 0) + s.turn;
  }
  turns.push(s.turn);
}
turns.sort((a, b) => a - b);
console.log(JSON.stringify(stats));
console.log('wins by difficulty', wins, 'median turns', turns[turns.length >> 1], 'max', turns[turns.length - 1]);
console.log(fails ? `FAIL ${fails}` : 'OK');
process.exit(fails ? 1 : 0);
