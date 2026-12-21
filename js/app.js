// Hexstead app: screens, host/client controllers, game UI.
import { RES, RES_INFO, MAPS, PRESETS, TERRAIN, compactBoard, expandBoard, isLand, VOYAGE_MAPS, VOYAGE_PRESETS } from './board.js';
import {
  createGame, apply, viewFor, COST, COLORS, DEV_INFO, legalVillages, legalRoads, legalTowns, legalShips, movableShips, shipMoveTargets,
  harborRatios, banditAllowed, stealTargets, sumRes, fmt,
  LIGHT_STAGES, stormable, clothVP,
  edgeCost, COST_BRIDGE, caravanTargets, COIN_PRICE, CARAVAN_MAX,
  HALLS, RAID_LEN, WARES, HALL_WARE, legalWalls, handLimit, WALL_MAX, legalWardenSpots, myWardens, defenseOf, raidStrength, chaseTargets, wardenMaxRank, costOf,
  isTK, TK, PROG, hasAll, sumAll, PROG_LIMIT, KNIGHT_NAMES, progTargets, knightCount, knightMoveTargets, canKnightAct, robberLocked, bankRatio, merchantSpots,
} from './engine.js';
import { needsBotAction } from './ai.js';
import { renderBoard, hexCenterOnScreen, resIcon, pieceIcon, portrait, wardenShape , hasArt, artUrl, colorId as colorIdOf } from './render.js';
import { sfx, FX, rollDice, fly, floatText, floatAt, resumeAudio } from './fx.js';
import { HostNet, ClientNet, newCode } from './net.js';

const VERSION = '5.2.4';
const $app = document.getElementById('app');
const $modal = document.getElementById('modal');
const $toasts = document.getElementById('toasts');
const LS = {
  get(k, d) { try { const v = localStorage.getItem('hx.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('hx.' + k, JSON.stringify(v)); } catch (e) { console.warn('save failed', e); } },
  del(k) { try { localStorage.removeItem('hx.' + k); } catch (e) {} },
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clientId = LS.get('clientId') || (() => { const id = Math.random().toString(36).slice(2) + Date.now().toString(36); LS.set('clientId', id); return id; })();
const colorHex = id => (COLORS.find(c => c.id === id) || COLORS[0]).hex;
const DIFF = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const BOT_NAMES = ['Barley', 'Juniper', 'Copper', 'Thistle', 'Marlow', 'Bramble', 'Rowan', 'Clover'];

// ---------------- app state ----------------
const S = {
  screen: 'home', role: null, // 'solo' | 'host' | 'client'
  me: 0, view: null, lobby: null, netStatus: '',
  ui: { mode: null, modal: null, md: {}, zoom: { k: 1, x: 0, y: 0 }, lastLog: -1, promptKey: '', rotateDismissed: LS.get('rotateOk', false) },
  settings: { navbar: LS.get('navbar', false), botSpeed: LS.get('botSpeed', 'normal'), sound: LS.get('sound', true), full: LS.get('full', true), follow: LS.get('follow', true) },
};
FX.sound = S.settings.sound;
const H = { state: null, lobby: null, net: null, conns: new Map(), botTimer: null }; // host side
const C = { net: null, code: null }; // client side

// ---------------- helpers ----------------
function toast(msg, err) {
  const d = document.createElement('div');
  d.className = 'toast' + (err ? ' err' : '');
  d.textContent = msg;
  $toasts.appendChild(d);
  while ($toasts.children.length > 3) $toasts.firstChild.remove();
  setTimeout(() => d.remove(), err ? 3200 : 2600);
}
function chime() { sfx('turn'); }
function buzz(ms = 60) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }
let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (S.screen === 'game') keepAwake(); appResume(); } else appPause(); });
window.addEventListener('pageshow', e => { if (e.persisted) appResume(); });
// Leaving the app mid-gesture or mid-animation must not leave the board stuck: reset everything transient on the way out and back.
function clearTransient() {
  document.querySelectorAll('.flyer,.tileglow,.harvest,.floattxt,.infopop,.diceroll,.turnban').forEach(e => e.remove());
  S.ui.rolling = false;
  if (S.ui.resetGesture) S.ui.resetGesture();
  if (S.ui.gesturing) { S.ui.renderPending = true; gestureEnd(); }
}
function appPause() { clearTransient(); }
function appResume() {
  S.ui.resumedAt = Date.now();
  clearTransient();
  pinPage();
  resumeAudio();
  if (H.state && H.net && H.net.revive) H.net.revive();
  if (H.state) scheduleBots();
  setTimeout(() => { pinPage(); if (S.screen === 'game' && S.view) { clampZoom(); renderGame(); } else render(); }, 60);
  setTimeout(() => { pinPage(); if (S.screen === 'game' && S.view) { clampZoom(); renderGame(); } }, 600);
}

const logText = t => esc(String(t).replace(/\bclay\b/g, 'brick').replace(/\bClay\b/g, 'Brick'));
const resChip = (k, n) => `<span class="chip" style="--rc:${RES_INFO[k].color}">${resIcon(k, 20)}${n > 1 ? '×' + n : ''}</span>`;
const resList = r => RES.filter(k => r[k]).map(k => resChip(k, r[k])).join('') + ['yarn', 'parchment', 'steel'].filter(k => r[k]).map(k => `<span class="chip wchip">${WARES[k].icon}${r[k] > 1 ? '×' + r[k] : ''}</span>`).join('') || '<i>nothing</i>';
const EXPANSIONS = [
  { id: 'wardens', icon: '⚔️', name: 'Towns & Knights', pts: 3, desc: 'Knights hold off the raider ship. Towns make cloth, paper and coin for city improvements, metropolises and progress cards.' },
  { id: 'caravans', icon: '🐪', name: 'Rivers & Caravans', pts: 1, desc: 'Bridge a river for coins, spend coins at the bazaar, send camel caravans.' },
  { id: 'fleets', icon: '🧭', name: 'Explorer Fleets', pts: 2, voyages: true, desc: 'Rescue stranded crews, find treasure in the Mist, fit faster sails.' },
  { id: 'isles', icon: '🗼', name: 'Isle Landmarks', pts: 2, voyages: true, desc: 'Trade cloth with weavers, storm pirate forts, build a lighthouse.' },
];
// "How it works" explainers for each expansion (lobby (i) buttons and How to Play).
const XROW = (img, emoji, title, body) => `<div class="xh-row"><span class="xh-ic">${hasArt(img) ? AIMG(img, 'mimg') : emoji}</span><div><b>${title}</b><div>${body}</div></div></div>`;
const XHELP = {
  bandit: () => `<h3>The Bandit</h3>
    ${XROW('bandit', '🥷', 'Who is the bandit?', 'A thief who camps on one land tile. While he sits there, that tile produces nothing, even when its number is rolled. He starts in the Dunes.')}
    ${XROW('token_hot', '7️⃣', 'Rolling a 7', 'Nobody collects. Anyone holding more than 7 cards discards half. Then the roller moves the bandit to any other land tile and steals 1 random card from a player with a building touching it.')}
    ${XROW('fortune_militia', '🛡️', 'Militia cards', 'Playing a Militia card moves the bandit the same way, without the discard. Play 3 or more to claim Largest Militia (+2 points).')}`,
  wardens: () => `<h3>Towns &amp; Knights</h3>
    <p class="xh-lead">A raider ship sails for the island. Raise knights to hold it off, grow your towns with city improvements, and draw progress cards. Fortune cards are not used. Your second starting building is a town. Adds 3 to the points needed to win.</p>
    ${XROW('', '🎲', 'The Event Die', 'A third die rolls with the other two. Three faces show the raider ship: it sails one step closer. The other three show a gate in yellow (Trade), blue (Politics) or green (Science): everyone whose improvement in that color is high enough draws a progress card. Level 1 draws on a red die of 1 or 2, level 2 on 1 to 3, and so on up to level 5 on any red die.')}
    ${XROW('sea_raider', '🏴‍☠️', 'The Raider Ship', `After ${RAID_LEN} steps the raiders land. Their strength is the number of towns on the board. The defense is the total strength of all active knights. Win: the strongest single defender is named Defender of the Realm (+1 point); on a tie, the tied players each draw a progress card. Lose: the players with the weakest defense each lose one town (it falls back to a village). Metropolises can't be taken. Then every knight goes inactive. The bandit stays in the desert until the raiders land the first time.`)}
    ${XROW('warden_red', '⚔️', 'Knights', `Recruit a basic knight ${costHtml(COST.warden)} on an empty corner touching your road. Promote it ${costHtml(COST.promote)} to strong, and to mighty once you have the Keep (Politics 3). You can have 2 of each. Activate a knight ${costHtml(COST.rally)} so it counts in the defense. From your next turn an active knight can act once (and then goes inactive): ride along your roads to an empty corner, push out a weaker rival knight, or chase the bandit off a tile it touches. Knights block other players' roads.`)}
    ${XROW('res_cloth', '🧵', 'Commodities', 'A town on pasture makes 1 wool and 1 Cloth, on forest 1 timber and 1 Paper, on mountains 1 ore and 1 Coin. Commodities count toward your hand on a 7 and can be stolen.')}
    ${XROW('hall_market', '🏛️', 'City Improvements', 'Three tracks of 5 levels, paid in commodities (level n costs n): Trade with Cloth, Politics with Coin, Science with Paper. You need a town to build. Level 3 unlocks a power: the Guild (trade commodities 2:1), the Keep (mighty knights) or the Waterworks (a free resource when a roll gives you nothing). The first to level 4 in a track gets its Metropolis on one of their towns (+2 points). Reaching level 5 first takes it from a player still at level 4.')}
    ${XROW('card_back', '📜', 'Progress Cards', `Three decks of 18 (Trade, Politics, Science). Play any number on your turn after rolling (the Diviner is played before you roll). You can hold ${PROG_LIMIT}; point cards are revealed at once. The Trader card puts the Trader on a tile next to you: you trade its resource 2:1 and he is worth 1 point while you hold him.`)}
    ${XROW('town_red', '🏰', 'Town Walls', `Ring a town with a wall ${costHtml(COST.wall)} (up to ${WALL_MAX}). Each one raises your safe hand size on a 7 by 2. A town that falls to the raiders loses its wall.`)}`,
  caravans: () => `<h3>Rivers &amp; Caravans</h3>
    <p class="xh-lead">A river crosses the island and a desert oasis sends out camel caravans. Earn coins and spend them at the bazaar. Adds 1 to the points needed to win.</p>
    ${XROW('bridge', '🌉', 'River and Bridges', `A road built along the river is a bridge ${costHtml(COST_BRIDGE)} and earns you 1 coin. A village or town beside the river earns 1 coin too.`)}
    ${XROW('res_coin', '🪙', 'Coins', `Spend ${COIN_PRICE} coins at the bazaar for any resource, up to twice per turn. The player with the most coins (at least 4) holds the Golden Purse (+1 point).`)}
    ${XROW('camel_red', '🐪', 'Caravans', `Send a camel ${costHtml(COST.caravan)} to extend the line from the oasis. You earn 1 coin, and every other player with a building at its stop earns 1. Whoever sends the most camels (at least 3) is Caravan Master (+1 point).`)}`,
  fleets: () => `<h3>Explorer Fleets</h3>
    <p class="xh-lead">Seafolk only. Explore the outer isles, rescue stranded crews and dig up treasure. Adds 2 to the points needed to win.</p>
    ${XROW('castaway', '🆘', 'Stranded Crews', 'Crews wait on the coasts of outer isles. Reach one with a ship, road or village to rescue them for 1 point each.')}
    ${XROW('treasure_chest', '💰', 'Sunken Treasure', 'Some Mist tiles hide treasure. Whoever reveals one picks 2 free resources.')}
    ${XROW('tile_mist', '🌫️', 'Cartographer', 'The first player to lift 3 Mist tiles becomes the Cartographer (+2 points).')}
    ${XROW('btn_sail', '⛵', 'Swift Sails', `Buy Swift Sails ${costHtml(COST.swift)} in the Deck panel to Set Sail twice per turn.`)}`,
  isles: () => `<h3>Isle Landmarks</h3>
    <p class="xh-lead">Seafolk only. Trade with weavers, storm pirate forts and build a lighthouse. Adds 2 to the points needed to win.</p>
    ${XROW('weaver_hamlet', '🏡', 'Weaver Hamlets', 'Two hamlets sit on outer isles with their own number. When it rolls, everyone with a building on or beside the hamlet, or a ship touching it, gets 1 cloth. Every 2 cloth is worth 1 point.')}
    ${XROW('pirate_fort', '🏯', 'Pirate Forts', `With a ship touching a fort, storm it once per turn for ${costHtml(COST.storm)}. Roll 4 or more to land a hit. The second hit captures it as your own village, plus 2 resources of plunder.`)}
    ${XROW('lighthouse_4', '🗼', 'The Lighthouse', 'Your own wonder, built in 4 stages from the Deck panel. You need a village or town on a harbor. Each stage has its own cost; once all 4 are done it is lit for +2 points, and the first lighthouse lit in the game earns +1 more.')}`,
};
// tiny stat icons for the top player bar
const ICO_SWORD = '<svg class="sti" viewBox="0 0 16 16"><path d="M8 1 L9.3 3 V10 H6.7 V3 Z" fill="#e8eef5" stroke="#2a1d10" stroke-width=".7"/><rect x="4.5" y="10" width="7" height="1.6" rx=".6" fill="#c9a04a" stroke="#2a1d10" stroke-width=".6"/><rect x="7.2" y="11.6" width="1.6" height="3" fill="#6d4a2a"/></svg>';
const ICO_TROPHY = '<svg class="tro" viewBox="0 0 20 20"><path d="M5 2 H15 V6 Q15 11 10 12 Q5 11 5 6 Z" fill="currentColor" stroke="rgba(0,0,0,.45)" stroke-width=".8"/><path d="M5 4 H2.5 Q2.5 8 5.5 8.5 M15 4 H17.5 Q17.5 8 14.5 8.5" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="9" y="12" width="2" height="3" fill="currentColor"/><rect x="6" y="15" width="8" height="2.6" rx=".6" fill="currentColor" stroke="rgba(0,0,0,.45)" stroke-width=".8"/></svg>';
const ICO_CARDS = '<svg class="sti" viewBox="0 0 16 16"><rect x="1.5" y="3.5" width="8" height="11" rx="1.5" fill="#d9cfb8" stroke="#3a2612" stroke-width="1" transform="rotate(-12 5.5 9)"/><rect x="6" y="2" width="8" height="11" rx="1.5" fill="#fff8e6" stroke="#3a2612" stroke-width="1" transform="rotate(8 10 7.5)"/></svg>';
const ICO_ROAD = '<svg class="sti" viewBox="0 0 16 16"><path d="M5 15 L7 1 H9 L11 15 Z" fill="#6d5a44" stroke="#2a1d10" stroke-width=".8"/><path d="M8 2.5 V5 M8 7 V9.5 M8 11.5 V14" stroke="#ffe39a" stroke-width="1.1"/></svg>';
const ICO_FORT = '<svg class="sti" viewBox="0 0 16 16"><rect x="3" y="1.5" width="10" height="13" rx="1.6" fill="#6b3f8a" stroke="#ffe6a8" stroke-width="1"/><path d="M8 4.5 l1 2.1 2.3.3 -1.7 1.6 .4 2.3 -2-1.1 -2 1.1 .4-2.3 -1.7-1.6 2.3-.3z" fill="#ffd54a"/></svg>';
function suggestedVP(o) { return (o.mode === 'voyages' ? 12 : 10) + EXPANSIONS.reduce((s, x) => s + (o[x.id] && (!x.voyages || o.mode === 'voyages') ? x.pts : 0), 0); }
const costDock = c => RES.filter(k => c[k]).map(k => `<span class="cq">${resIcon(k, 13)}${c[k] > 1 ? `<small>×${c[k]}</small>` : ''}</span>`).join('');
const costHtml = c => RES.filter(k => c[k]).map(k => resIcon(k, 13).repeat(c[k])).join('');
const hasRes = (have, cost) => have && RES.every(k => (have[k] || 0) >= (cost[k] || 0));
const pname = pid => S.view ? esc(S.view.players[pid].name) : '';

// ---------------- session persistence ----------------
function saveSession() {
  if (S.role === 'solo' || S.role === 'host') {
    LS.set('host', { role: S.role, lobby: H.lobby, state: H.state, at: Date.now() });
    LS.set('session', { role: S.role });
  } else if (S.role === 'client') LS.set('session', { role: 'client', code: C.code });
}
function clearSession() { LS.del('session'); }

// ---------------- host controller ----------------
function hostOpen(role, resume) {
  S.role = role;
  if (resume) {
    const sv = LS.get('host');
    H.lobby = sv.lobby; H.state = sv.state;
    H.lobby.seats.forEach(s => { if (s.type === 'remote') s.connected = false; });
  } else {
    const name = LS.get('name', 'Player');
    H.lobby = {
      code: role === 'host' ? newCode() : null, started: false,
      opts: { mode: 'classic', map: 'random', vpToWin: 10, friendlyBandit: false, extraBuild: true },
      seats: [{ type: 'host', name, color: LS.get('color', 'red'), clientId }],
    };
    if (role === 'solo') { addBot('medium'); addBot('medium'); }
    H.state = null;
  }
  if (role === 'host') startHostNet();
  S.me = 0;
  if (H.state) { S.screen = 'game'; refreshHostView(); keepAwake(); scheduleBots(); }
  else S.screen = 'lobby';
  saveSession();
  render();
}
function startHostNet() {
  if (H.net) H.net.close();
  S.netStatus = 'connecting';
  H.net = new HostNet(H.lobby.code, {
    onOpen: () => { S.netStatus = 'online'; render(); },
    onMessage: hostOnMessage,
    onClose: conn => {
      const cid = H.conns.get(conn); H.conns.delete(conn);
      const seat = H.lobby.seats.find(s => s.clientId === cid && s.type === 'remote');
      if (seat && ![...H.conns.values()].includes(cid)) { seat.connected = false; if (!H.lobby.started) H.lobby.seats = H.lobby.seats.filter(s => s !== seat); hostBroadcast(); render(); }
    },
    onError: m => { S.netStatus = 'error'; toast(m, true); render(); },
  });
}
function hostOnMessage(conn, m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'hello') {
    const cid = String(m.clientId || '').slice(0, 64), name = String(m.name || 'Guest').slice(0, 16);
    let seat = H.lobby.seats.find(s => s.clientId === cid && s.type === 'remote');
    if (!seat && H.lobby.started) seat = H.lobby.seats.find(s => s.type === 'remote' && !s.connected && s.name.toLowerCase() === name.toLowerCase());
    if (!seat && H.lobby.started) {
      // allow taking over a bot seat? no: reject politely
      H.net.send(conn, { t: 'error', msg: 'This game already started.', fatal: true });
      return;
    }
    if (!seat) {
      if (H.lobby.seats.length >= 6) { H.net.send(conn, { t: 'error', msg: 'The game is full (6 players).', fatal: true }); return; }
      const used = new Set(H.lobby.seats.map(s => s.color));
      const want = m.color && !used.has(m.color) ? m.color : COLORS.find(c => !used.has(c.id)).id;
      seat = { type: 'remote', name, color: want, clientId: cid, connected: true };
      H.lobby.seats.push(seat);
      toast(`${name} joined`);
    }
    seat.clientId = cid; seat.connected = true;
    H.conns.set(conn, cid);
    if (H.state) { const p = H.state.players.find(p => p.clientId === cid) || H.state.players[H.lobby.seats.indexOf(seat)]; if (p) p.clientId = cid; }
    hostBroadcast(); render();
    return;
  }
  const cid = H.conns.get(conn);
  if (!cid) return;
  const seatIdx = H.lobby.seats.findIndex(s => s.clientId === cid);
  if (seatIdx < 0) return;
  if (m.t === 'lobbySet' && !H.lobby.started) {
    const seat = H.lobby.seats[seatIdx];
    if (m.name) seat.name = String(m.name).slice(0, 16);
    if (m.color && !H.lobby.seats.some(s => s !== seat && s.color === m.color) && COLORS.some(c => c.id === m.color)) seat.color = m.color;
    hostBroadcast(); render();
  } else if (m.t === 'action' && H.state) {
    const r = hostAct(seatIdx, m.action);
    if (!r.ok) H.net.send(conn, { t: 'error', msg: r.error });
  } else if (m.t === 'needBoard') { conn._bkey = null; hostBroadcast(); }
  else if (m.t === 'ping') H.net.send(conn, { t: 'pong' });
}
function hostAct(pid, action) {
  const r = apply(H.state, pid, action);
  if (r.ok) hostChanged();
  return r;
}
function hostChanged() {
  saveSession();
  hostBroadcast();
  refreshHostView();
  // a drawing bug must never stop the game: keep the computer players moving whatever happens on screen
  try { render(); } catch (e) { console.error('render failed', e); }
  scheduleBots();
}
function refreshHostView() { S.view = viewFor(H.state, S.me); }
function hostBroadcast() {
  if (!H.net) return;
  for (const [conn, cid] of H.conns) {
    if (!H.lobby.started) H.net.send(conn, { t: 'lobby', lobby: publicLobby(), you: cid });
    else {
      const idx = H.lobby.seats.findIndex(s => s.clientId === cid);
      if (idx < 0) continue;
      const view = viewFor(H.state, idx);
      const bkey = H.state.seed + ':' + H.state.board.name + ':' + (H.state.boardVer || 0);
      let board;
      if (conn._bkey !== bkey) { board = compactBoard(H.state.board); conn._bkey = bkey; }
      delete view.board;
      H.net.send(conn, { t: 'state', view, board, seat: idx, code: H.lobby.code });
    }
  }
}
function publicLobby() { return { code: H.lobby.code, started: H.lobby.started, opts: H.lobby.opts, seats: H.lobby.seats.map(s => ({ type: s.type, name: s.name, color: s.color, difficulty: s.difficulty, connected: s.type !== 'remote' || s.connected, clientId: s.clientId })) }; }
function scheduleBots() {
  clearTimeout(H.botTimer);
  if (!H.state || H.state.phase === 'over') return;
  const next = needsBotAction(H.state);
  if (!next) return;
  const [pid, action] = next;
  const fast = S.settings.botSpeed === 'fast';
  let delay = H.state.phase === 'setup' ? (fast ? 300 : 1000) : (fast ? 350 : 1200);
  if (action && action.type === 'roll') delay += fast ? 100 : 400;
  if (!action) { // waiting on humans
    // a computer's trade offer that people leave unanswered is withdrawn after a while, so the game never sits stuck
    const o = H.state.offer, from = o && H.state.players[o.from];
    if (o && from && from.kind === 'bot' && H.state.current === o.from) {
      if (H.offerWait !== o.id) { H.offerWait = o.id; H.offerSince = Date.now(); }
      else if (Date.now() - H.offerSince > 25000) { apply(H.state, o.from, { type: 'cancelTrade' }); H.offerWait = null; hostChanged(); return; }
    }
    H.botTimer = setTimeout(scheduleBots, 1500); return;
  }
  const run = looked => {
    if (!H.state) return;
    const again = needsBotAction(H.state);
    if (!again || again[0] !== pid || !again[1]) return scheduleBots();
    // glide the camera over the spot first, then make the move once it is in view
    if (!looked && pid !== S.me && S.view && panToSpot(S.view, actionSpot(again[1]))) { H.botTimer = setTimeout(() => run(true), CAM_MS + 200); return; }
    const r = apply(H.state, pid, again[1]);
    if (!r.ok) {
      console.warn('bot action failed', again[1], r.error);
      // keep the game moving
      if (H.state.phase === 'main' && H.state.current === pid) apply(H.state, pid, H.state.offer ? { type: 'cancelTrade' } : { type: 'endTurn' });
      else if (H.state.phase === 'extra') apply(H.state, pid, { type: 'endTurn' });
      else if (H.state.offer && again[1].type === 'respondTrade') apply(H.state, pid, { type: 'respondTrade', id: H.state.offer.id, accept: false });
    }
    hostChanged();
  };
  H.botTimer = setTimeout(() => run(false), delay);
}
function addBot(diff) {
  const used = new Set(H.lobby.seats.map(s => s.color));
  const names = new Set(H.lobby.seats.map(s => s.name));
  const name = BOT_NAMES.find(n => !names.has(n)) || 'Bot';
  H.lobby.seats.push({ type: 'bot', name, color: COLORS.find(c => !used.has(c.id)).id, difficulty: diff });
}
function hostStartGame() {
  fullLeft = false;
  const L = H.lobby;
  if (L.seats.length < 2) return toast('Add at least one more player', true);
  const n = L.seats.length;
  const mapType = n >= 5 ? 'extended' : 'standard';
  let mapMode = L.opts.map === 'wild' ? 'wild' : L.opts.map === 'spiral' && mapType === 'standard' ? 'spiral' : 'balanced', presetId;
  const list = L.opts.mode === 'voyages' ? VOYAGE_PRESETS[mapType] : PRESETS[mapType];
  if (L.opts.map.startsWith('preset:')) {
    const id = L.opts.map.slice(7);
    mapMode = 'preset'; presetId = list.some(p => p.id === id) ? id : list[0].id;
  }
  H.state = createGame({
    players: L.seats.map(s => ({ name: s.name, color: colorHex(s.color), kind: s.type === 'bot' ? 'bot' : 'human', difficulty: s.difficulty, clientId: s.clientId })),
    mapType, mapMode, presetId, mode: L.opts.mode || 'classic', vpToWin: L.opts.vpToWin, friendlyBandit: L.opts.friendlyBandit, wardens: !!L.opts.wardens, caravans: !!L.opts.caravans, fleets: !!(L.opts.fleets && L.opts.mode === 'voyages'), isles: !!(L.opts.isles && L.opts.mode === 'voyages'), extraBuild: n >= 5 && L.opts.extraBuild,
  });
  L.started = true;
  S.screen = 'game';
  S.ui.zoom = { k: 1, x: 0, y: 0 };
  S.ui.lastLog = -1;
  keepAwake();
  hostChanged();
}

// ---------------- client controller ----------------
function clientJoin(code, resume) {
  code = code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (code.length !== 4) return toast('Enter the 4-letter code', true);
  S.role = 'client'; C.code = code; S.lobby = null; S.view = null;
  if (C.net) C.net.close();
  S.screen = 'connecting';
  C.net = new ClientNet(code, () => ({ t: 'hello', clientId, name: LS.get('name', 'Player'), color: LS.get('color', null) }), {
    onStatus: st => { S.netStatus = st; if (S.screen !== 'home') render(); },
    onMessage: clientOnMessage,
  });
  saveSession();
  render();
}
function clientOnMessage(m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'lobby') { S.lobby = m.lobby; S.screen = 'clientLobby'; render(); }
  else if (m.t === 'state') {
    const first = S.screen !== 'game';
    if (m.board) C.board = expandBoard(m.board);
    if (!C.board) { C.net.send({ t: 'needBoard' }); return; }
    m.view.board = C.board;
    S.view = m.view; S.me = m.seat; S.screen = 'game';
    if (first) { S.ui.lastLog = -1; keepAwake(); }
    render();
  } else if (m.t === 'error') {
    toast(m.msg, true);
    if (m.fatal) { leaveGame(); } else if (S.screen === 'game') { S.ui.pending = null; renderGame(); }
  }
}
function send(action) {
  if (S.role === 'client') { if (!C.net.send({ t: 'action', action })) toast('Reconnecting… try again in a moment', true); return; }
  const r = hostAct(S.me, action);
  if (!r.ok) { toast(r.error, true); S.ui.pending = null; if (S.screen === 'game') renderGame(); }
  return r;
}
function leaveGame(keep) {
  clearTimeout(H.botTimer);
  if (H.net) { H.net.close(); H.net = null; }
  if (C.net) { C.net.close(); C.net = null; }
  H.conns.clear();
  if (!keep) clearSession();
  S.role = null; S.view = null; S.lobby = null; S.screen = 'home'; S.ui.modal = null; S.ui.mode = null;
  try { wakeLock && wakeLock.release(); } catch (e) {}
  render();
}

// ---------------- rendering ----------------
function render() {
  const fn = SCREENS[S.screen] || SCREENS.home;
  fn();
  renderModal();
  checkRotate();
}
function checkRotate() {
  const show = S.screen === 'game' && !S.ui.rotateDismissed && window.innerHeight > window.innerWidth && window.innerWidth < 700;
  document.getElementById('rotate').classList.toggle('hidden', !show);
}
// The page itself must never scroll (only inner panels do); browsers can still scroll it to show a focused element.
const pinPage = () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); for (const e of [document.documentElement, document.body, document.getElementById('app')]) if (e && (e.scrollTop || e.scrollLeft)) { e.scrollTop = 0; e.scrollLeft = 0; } };
window.addEventListener('scroll', pinPage, { passive: true });
document.addEventListener('focusin', () => requestAnimationFrame(pinPage));
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => setTimeout(pinPage, 50));
// Full screen hides the phone's status bar (Android). iPhone web apps can't do this; there the status bar blends in.
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
let fullHoldUntil = 0, edgeExit = false, edgeT = null;
function goFull() {
  const d = document.documentElement;
  if (IOS || !S.settings.full || document.fullscreenElement || !d.requestFullscreen || Date.now() < fullHoldUntil) return;
  d.requestFullscreen({ navigationUI: S.settings.navbar ? 'show' : 'hide' }).then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} }).catch(() => {});
}
let fullLeft = false; // if the player backs out of full screen, don't force it again until the next game
document.addEventListener('pointerup', () => { if ((S.screen === 'game' || S.screen === 'lobby') && !fullLeft) goFull(); }, { passive: true });
// Android: a swipe in from the screen edge means the player wants the phone's Back/Home/Recents buttons.
// Step out of full screen so the buttons stay put, and don't jump back in for a while.
document.addEventListener('touchstart', e => {
  const t = e.touches[0]; edgeT = null;
  if (IOS || !document.fullscreenElement || !t) return;
  const m = 28, W = window.innerWidth, H = window.innerHeight;
  edgeT = t.clientY > H - m ? { x: t.clientX, y: t.clientY, dx: 0, dy: -1 } : t.clientX > W - m ? { x: t.clientX, y: t.clientY, dx: -1, dy: 0 } : t.clientX < m ? { x: t.clientX, y: t.clientY, dx: 1, dy: 0 } : null;
}, { passive: true, capture: true });
document.addEventListener('touchmove', e => {
  const t = e.touches[0];
  if (!edgeT || !t || !document.fullscreenElement) return;
  if ((t.clientX - edgeT.x) * edgeT.dx + (t.clientY - edgeT.y) * edgeT.dy > 18) { edgeT = null; edgeExit = true; fullHoldUntil = Date.now() + 12000; document.exitFullscreen().catch(() => {}); }
}, { passive: true, capture: true });
document.addEventListener('fullscreenchange', () => setTimeout(() => { if (!document.fullscreenElement && !edgeExit) fullLeft = true; edgeExit = false; pinPage(); if (S.screen === 'game') renderGame(); }, 120));
let rsT, lastLand = window.innerWidth > window.innerHeight; window.addEventListener('resize', () => { checkRotate(); clearTimeout(rsT); rsT = setTimeout(() => { if (S.screen === 'game') { const land = window.innerWidth > window.innerHeight; if (land !== lastLand) S.ui.zoom = { k: 1, x: 0, y: 0 }; lastLand = land; renderGame(); } }, 150); });

const AIMG = (n, cls = '', alt = '') => `<img class="${cls}" src="${artUrl(n)}" alt="${alt}" draggable="false">`;
const LOGO_SVG = `<svg viewBox="0 0 200 180"><polygon points="100,6 182,50 182,130 100,174 18,130 18,50" fill="#2c6fa6" stroke="#f6ebcf" stroke-width="8"/>
<polygon points="100,30 160,62 160,118 100,150 40,118 40,62" fill="#dcae2c"/><path d="M40 118 L70 100 L100 112 L130 92 L160 104 L160 118 L100 150 Z" fill="#3f7d3a"/>
<path d="M78 112 L78 82 L100 64 L122 82 L122 112 Z" fill="#c8352b" stroke="#2a1608" stroke-width="5" stroke-linejoin="round"/><rect x="93" y="92" width="14" height="20" fill="#2a1608"/></svg>`;
const LOGO = hasArt('logo') ? AIMG('logo', 'logoimg') : LOGO_SVG;

const SCREENS = {
  home() {
    const sv = LS.get('host');
    const sess = LS.get('session');
    const canResume = sv && sv.state && sv.state.phase !== 'over';
    $app.innerHTML = `<div class="screen home">
      <div class="logo">${hasArt('logo_text') ? `${AIMG('logo_text', 'logotext', 'Hexstead')}<h1 class="sr">Hexstead</h1>` : `${LOGO}<h1>Hexstead</h1>`}<div class="tag">Settle the isle. Trade the harvest. Build your way to ten.</div></div>
      <div class="menu card">
        <label class="field">Your name<input class="text" id="nm" maxlength="16" value="${esc(LS.get('name', ''))}" placeholder="Name"></label>
        ${canResume ? `<button class="btn green" data-act="resume">▶ Resume ${sv.role === 'host' ? 'hosted game' : 'game'}</button>` : ''}
        ${sess && sess.role === 'client' && sess.code ? `<button class="btn green" data-act="rejoin">▶ Rejoin game ${esc(sess.code)}</button>` : ''}
        <button class="btn" data-act="solo">Play vs Computer</button>
        <button class="btn" data-act="host">Host a Game</button>
        <button class="btn alt" data-act="joinScreen">Join a Game</button>
        <button class="btn alt small" data-act="rules">How to Play</button>
        <div class="muted" style="text-align:center">v${VERSION}</div>
      </div></div>`;
  },
  join() {
    const pre = new URLSearchParams(location.search).get('join') || '';
    $app.innerHTML = `<div class="screen home"><div class="logo">${LOGO}<h1>Join</h1></div>
      <div class="menu card">
        <label class="field">Your name<input class="text" id="nm" maxlength="16" value="${esc(LS.get('name', ''))}" placeholder="Name"></label>
        <label class="field">Game Code<input class="text" id="code" maxlength="4" value="${esc(pre)}" placeholder="ABCD" style="text-transform:uppercase;letter-spacing:6px;font-size:24px;text-align:center" autocapitalize="characters" autocomplete="off"></label>
        <button class="btn" data-act="join">Join</button>
        <button class="btn alt small" data-act="home">Back</button>
        <div class="muted">Both phones need internet (Wi-Fi or cellular). The host phone runs the game.</div>
      </div></div>`;
  },
  connecting() {
    const msg = { connecting: 'Connecting to host…', nohost: 'Waiting for the host… (is their game open?)', offline: 'No connection, retrying…', lost: 'Connection lost, retrying…', open: 'Connected! Waiting for lobby…' }[S.netStatus] || 'Connecting…';
    $app.innerHTML = `<div class="screen home"><div class="logo">${LOGO}<h1>${esc(C.code)}</h1><div class="tag">${msg}</div><br><button class="btn alt small" data-act="leave">Cancel</button></div></div>`;
  },
  lobby() { renderLobby(true); },
  clientLobby() { renderLobby(false); },
  game() { renderGame(); },
};

function renderLobby(isHost) {
  const L = isHost ? publicLobby() : S.lobby;
  const n = L.seats.length;
  const mapType = n >= 5 ? 'extended' : 'standard';
  const presets = L.opts.mode === 'voyages' ? VOYAGE_PRESETS[mapType] : PRESETS[mapType];
  const used = new Set(L.seats.map(s => s.color));
  const mySeat = L.seats.findIndex(s => s.clientId === clientId);
  const seatHtml = L.seats.map((s, i) => `<div class="seat">
      <button class="sw" style="background:${colorHex(s.color)}" ${isHost || i === mySeat ? `data-act="cycleColor" data-i="${i}"` : ''} aria-label="color"></button>
      <div class="nm">${esc(s.name)} ${s.type === 'bot' ? '🤖' : s.type === 'host' ? '👑' : '📱'} ${s.connected === false ? '<span class="dot-off">Offline</span>' : ''}${i === mySeat ? ' <span class="muted">(you)</span>' : ''}</div>
      ${s.type === 'bot' ? (isHost ? `<div class="seg">${['easy', 'medium', 'hard'].map(d => `<button class="${s.difficulty === d ? 'on' : ''}" data-act="botDiff" data-i="${i}" data-d="${d}">${DIFF[d]}</button>`).join('')}</div>` : `<span class="muted">${DIFF[s.difficulty]}</span>`) : ''}
      ${isHost && i > 0 ? `<button class="btn tiny alt" data-act="removeSeat" data-i="${i}">✕</button>` : ''}
    </div>`).join('');
  const RANDOMS = L.opts.mode === 'voyages' ? [['random', 'Random archipelago']] : [['random', 'Balanced random'], ...(mapType === 'standard' ? [['spiral', 'Rulebook spiral numbers']] : []), ['wild', 'Wild random']];
  const curPreset = L.opts.map.startsWith('preset:') ? (presets.find(p => 'preset:' + p.id === L.opts.map) || presets[0]) : null;
  const curMap = curPreset ? curPreset.name : (RANDOMS.find(r => r[0] === L.opts.map) || RANDOMS[0])[1];
  const mapSel = isHost ? `<select class="text" id="mapSel">
      ${RANDOMS.map(([v, t]) => `<option value="${v}" ${L.opts.map === v ? 'selected' : ''}>${t}</option>`).join('')}
      <optgroup label="Set maps">${presets.map(p => `<option value="preset:${p.id}" ${curPreset === p ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>
    </select>` : `<b>${esc(curMap)}</b>`;
  const left = S.role === 'host' || S.role === 'client'
    ? `<div class="card"><h3>Game Code</h3><div class="code">${esc(L.code)}</div>
        <div class="muted" style="text-align:center">${isHost ? (S.netStatus === 'online' ? '🟢 Open for players' : '🟡 Opening…') : '🟢 Connected'}</div>
        <p class="muted">On the other phone: open Hexstead → <b>Join a Game</b> → enter this code.</p>
        ${isHost ? `<button class="btn alt small" data-act="share">Share Invite Link</button>` : ''}
      </div>`
    : '';
  const keepScroll = document.querySelector('.lobby .lcol')?.scrollTop || 0;
  setTimeout(() => { const lc = document.querySelector('.lobby .lcol'); if (lc && keepScroll) lc.scrollTop = keepScroll; }, 0);
  $app.innerHTML = `<div class="screen"><div class="lobby">
    <div class="lcol">${left}
      <div class="card"><h3>Game Setup</h3>
        <div class="modepick">${[['classic', '🏝️', 'Classic', 'One big island. Build, trade and race to the goal.'], ['voyages', '⛵', 'Seafolk', 'Several islands. Sail ships, explore the Mist, settle outer isles for bonus points.']].map(([k, ic, nm, d]) => `<button class="modecard ${(L.opts.mode || 'classic') === k ? 'on' : ''}" ${isHost ? `data-act="setMode" data-v="${k}"` : 'disabled'}><span class="mi">${hasArt('mode_' + k) ? AIMG('mode_' + k, 'mimg') : ic}</span><span class="mt"><b>${nm}</b><small>${d}</small></span></button>`).join('')}</div>
        <div class="row" style="margin:8px 0 4px"><span class="grow"><b>Map</b> <span class="muted">${n} players</span></span>${mapSel}</div>
        <div class="xhead"><b>Expansions</b> <span class="muted">Optional. Turn on any mix; they all work together.</span></div>
        <div class="xlist">${EXPANSIONS.map(x => { const locked = x.voyages && L.opts.mode !== 'voyages'; const on = !!L.opts[x.id] && !locked; return `<label class="xcard ${on ? 'on' : ''} ${locked ? 'locked' : ''}"><input type="checkbox" class="xopt" data-x="${x.id}" ${on ? 'checked' : ''} ${isHost && !locked ? '' : 'disabled'}><span class="xi">${hasArt('x_' + x.id) ? AIMG('x_' + x.id, 'mimg') : x.icon}</span><span class="xt"><b>${x.name}</b><small>${x.desc}</small></span><span class="xm"><span class="xmt"><button class="xinfo" data-act="xinfo" data-x="${x.id}" aria-label="How it works">i</button><span class="pts">+${x.pts} pts</span></span>${x.voyages ? `<span class="req">${locked ? 'Needs Voyages' : 'Voyages'}</span>` : ''}<span class="sw"></span></span></label>`; }).join('')}</div>
        <div class="row goalrow"><span class="grow"><b>Points to Win</b> <span class="muted">suggested ${suggestedVP(L.opts)}</span></span>${isHost ? `<button class="btn tiny alt" data-act="vp" data-v="${Math.max(6, L.opts.vpToWin - 1)}">−</button><b class="goalv">${L.opts.vpToWin}</b><button class="btn tiny alt" data-act="vp" data-v="${Math.min(25, L.opts.vpToWin + 1)}">+</button>` : `<b class="goalv">${L.opts.vpToWin}</b>`}</div>
        <div class="xhead"><b>House Rules</b></div>
        <label class="toggle"><input type="checkbox" id="friendly" ${L.opts.friendlyBandit ? 'checked' : ''} ${isHost ? '' : 'disabled'}> Friendly bandit <span class="muted">(can't target players with 2 or fewer points)</span></label>
        ${n >= 5 ? `<label class="toggle"><input type="checkbox" id="extra" ${L.opts.extraBuild ? 'checked' : ''} ${isHost ? '' : 'disabled'}> Extra build phase <span class="muted">(others may build after each turn)</span></label>` : ''}
      </div>
    </div>
    <div class="card" style="display:flex;flex-direction:column;min-height:0">
      <h3>Players (${n}/6)</h3>
      <div style="flex:1;overflow:auto">${seatHtml}</div>
      ${!isHost && mySeat >= 0 ? `<div class="row" style="margin:6px 0"><span class="muted">Your Color</span><div class="colors">${COLORS.map(c => `<button class="${L.seats[mySeat].color === c.id ? 'on' : ''} ${used.has(c.id) && L.seats[mySeat].color !== c.id ? 'taken' : ''}" style="background:${c.hex}" data-act="myColor" data-c="${c.id}"></button>`).join('')}</div></div>` : ''}
      <div class="row" style="margin-top:6px">
        ${isHost && n < 6 ? `<button class="btn alt small" data-act="addBot">+ Computer</button>` : ''}
        <span class="grow"></span>
        <button class="btn alt small" data-act="leave">Leave</button>
        ${isHost ? `<button class="btn green" data-act="start" ${n < 2 ? 'disabled' : ''}>Start Game</button>` : '<span class="muted">Waiting for the host to start…</span>'}
      </div>
    </div></div></div>`;
  const ms = document.getElementById('mapSel');
  if (ms) ms.onchange = () => { H.lobby.opts.map = ms.value; hostBroadcast(); saveSession(); };
  if (isHost) document.querySelectorAll('.xopt').forEach(cb => { cb.onchange = () => { H.lobby.opts[cb.dataset.x] = cb.checked; H.lobby.opts.vpToWin = suggestedVP(H.lobby.opts); hostBroadcast(); saveSession(); render(); }; });
  const fr = document.getElementById('friendly');
  if (fr && isHost) fr.onchange = () => { H.lobby.opts.friendlyBandit = fr.checked; hostBroadcast(); };
  const ex = document.getElementById('extra');
  if (ex && isHost) ex.onchange = () => { H.lobby.opts.extraBuild = ex.checked; hostBroadcast(); };
}

// ---------------- game screen ----------------
function myTurnActor(v) {
  if (v.phase === 'extra') return v.extra.queue[0];
  return v.current;
}
function canBuildNow(v) { return (v.phase === 'main' && v.current === S.me) || (v.phase === 'extra' && v.extra.queue[0] === S.me); }
function computeTargets(v) {
  const me = S.me, ui = S.ui;
  const t = { vertexTargets: null, edgeTargets: null, shipTargets: null, hexTargets: null };
  if (v.phase === 'over') return t;
  if (v.phase === 'setup' && v.current === me) {
    if (v.setup.step === 'village') t.vertexTargets = legalVillages(v, me, true);
    else { t.edgeTargets = legalRoads(v, me, v.setup.lastVertex); if (v.options.voyages) t.shipTargets = legalShips(v, me).filter(e => v.board.edges[e].v.includes(v.setup.lastVertex)); }
  } else if (v.phase === 'roadwork' && v.current === me) {
    const p = v.players[me];
    if (p.roadsLeft) t.edgeTargets = legalRoads(v, me);
    if (p.shipsLeft) t.shipTargets = legalShips(v, me);
  } else if (v.phase === 'pick' && v.pick && v.pick.pid === me) {
    if (v.pick.kind === 'hex') t.hexTargets = new Set(v.pick.targets);
    if (v.pick.kind === 'edge') t.edgeTargets = v.pick.targets;
    if (v.pick.kind === 'vertex') t.vertexTargets = v.pick.targets;
  } else if (v.phase === 'bandit' && v.current === me) {
    const st = S.role !== 'client' && H.state ? H.state : v;
    let hs = v.board.hexes.filter(h => banditAllowed(st, me, h.id)).map(h => h.id);
    if (!hs.length) hs = v.board.hexes.filter(h => h.id !== v.bandit && isLand(h.terrain)).map(h => h.id);
    t.hexTargets = new Set(hs);
  } else if (canBuildNow(v)) {
    if (ui.mode === 'road') t.edgeTargets = legalRoads(v, me);
    if (ui.mode === 'ship') t.shipTargets = legalShips(v, me);
    if (ui.mode === 'village') t.vertexTargets = legalVillages(v, me, false);
    if (ui.mode === 'town') t.vertexTargets = legalTowns(v, me);
    if (ui.mode === 'warden') t.vertexTargets = legalWardenSpots(v, me);
    if (ui.mode === 'kmove' && ui.kFrom !== undefined) t.vertexTargets = knightMoveTargets(v, me, ui.kFrom);
    if (ui.mode === 'wall') t.vertexTargets = legalWalls(v, me);
    if (ui.mode === 'caravan') t.camelTargets = caravanTargets(v);
    if (v.options.isles && !ui.mode && v.phase === 'main' && v.current === me && !v.stormed) t.stormable = stormable(v, me);
    if (v.options.wardens && (!ui.mode || ui.mode === 'warden')) t.myWardens = new Set(myWardens(v, me).map(w => w.v));
    if (ui.mode === 'sail') {
      if (ui.sailFrom === undefined || ui.sailFrom === null) t.sailFrom = movableShips(v, me);
      else t.shipTargets = shipMoveTargets(v, me, ui.sailFrom), t.sailFromSel = ui.sailFrom;
    }
  }
  return t;
}
// pieces still in your box, laid out on the table like a real game's supply
function supplyHtml(v, pid, color) {
  const q = v.players[pid]; if (!q) return '';
  const it = (k, n, t) => `<span class="sp ${n ? '' : 'out'}" title="${t}: ${n} left"><span class="spi">${pieceIcon(k, color, 22)}</span><b>${n}</b></span>`;
  const kn = isTK(v) ? (q.wardensLeft ?? 0) : null;
  return `<div class="sptray" data-act="playerInfo" data-p="${pid}">${it('road', q.roadsLeft, 'Roads')}${v.options.voyages ? it('ship', q.shipsLeft, 'Ships') : ''}${it('village', q.villagesLeft, 'Villages')}${it('town', q.townsLeft, 'Towns')}${kn !== null ? it('warden', kn, 'Knights') : ''}</div>`;
}
function placeDice() {
  const d = document.getElementById('statusdice'), tb = document.getElementById('topbar'); if (!d || !tb) return;
  const cur = tb.querySelector('.pchip.cur') || tb.querySelector('.pchip');
  if (!cur || innerHeight > innerWidth) { d.style.left = ''; return; }
  const a = cur.getBoundingClientRect(), t = tb.getBoundingClientRect();
  let left = Math.max(2, a.left - t.left + 4);
  const dw = d.getBoundingClientRect().width || 110; left = Math.min(left, t.width - dw - 2);
  d.style.left = left + 'px';
}
function statusText(v) {
  const me = S.me, cur = v.players[v.current];
  const mine = v.current === me;
  const pend = S.ui.pending;
  if (pend) return [pend.label, 'Tap Confirm, or pick a different spot.'];
  switch (v.phase) {
    case 'setup': return mine ? (v.setup.step === 'village' ? (isTK(v) && v.setup.idx >= v.players.length ? ['Place a Town', 'Your second building starts as a town and pays out its neighbors.'] : ['Place a Village', v.options.voyages ? 'Starting villages go on the home island.' : 'Your second village pays out its neighbors.']) : [v.options.voyages ? 'Place a Road or Ship' : 'Place a Road', 'Next to your new building.']) : [`${esc(cur.name)} is settling…`, 'Setup'];
    case 'roll': return mine ? ['Your Turn: Roll!', v.players[me].dev.some(d => d.type === 'militia' && d.turn < v.turn) && !v.devPlayed ? 'You may play a Militia first.' : ''] : [`${esc(cur.name)} is rolling…`, ''];
    case 'discard': return v.discard && me in v.discard ? [`Discard ${v.discard[me]} Cards`, ''] : ['Waiting on Discards…', Object.keys(v.discard || {}).map(pname).join(', ')];
    case 'gold': return v.goldPick && me in v.goldPick ? ['Gold! Pick Resources', ''] : ['Miners Are Choosing…', ''];
    case 'bandit': return mine ? [v.options.voyages ? 'Move the Bandit or Raider' : 'Move the Bandit', 'Tap a glowing tile.'] : [`${esc(cur.name)} moves the bandit…`, ''];
    case 'pick': return v.pick && v.pick.pid === me ? [v.pick.kind === 'hand' ? 'Choose Cards to Take' : v.pick.card === 'trader' ? 'Place the Trader' : v.pick.card === 'envoy' ? 'Pick an Open Road' : v.pick.card === 'scheme' ? 'Pick a Rival Knight' : v.pick.first === null ? 'Pick a Token to Move' : 'Pick the Token to Swap With', 'Tap a glowing spot.'] : [`${esc(cur.name)} is choosing…`, ''];
    case 'roadwork': return mine ? [`Place ${v.roadBuilding} Free ${v.options.voyages ? 'Road/Ship' : 'Road'}${v.roadBuilding > 1 ? 's' : ''}`, ''] : [`${esc(cur.name)} is building…`, ''];
    case 'main': return mine && S.ui.mode === 'kmove' ? ['Move Your Knight', 'Tap a glowing corner on your roads.'] : mine && v.players[me].freeKnight && isTK(v) ? ['Place Your Free Knight', 'Open Knights & Towns to place it.'] : mine ? (S.ui.mode === 'sail' ? (S.ui.sailFrom == null ? ['Set Sail', 'Tap a ship at the loose end of a line.'] : ['Set Sail', 'Tap where the ship should go.']) : S.ui.mode === 'ship' ? ['Launch a Ship', 'Ships start at your village or town, or extend one of your ships (not from a road end), and never beside the sea raider.'] : S.ui.mode ? [`Tap Where to Build`, 'Tap the button again to cancel.'] : ['Build, Trade, or End Turn', '']) : [`${esc(cur.name)}'s turn`, v.offer ? 'Trading…' : ''];
    case 'extra': return v.extra.queue[0] === me ? ['Extra Build Phase', 'Build now, or pass.'] : [`${pname(v.extra.queue[0])} may build…`, 'Extra build phase'];
    case 'over': return [`${esc(v.players[v.winner].name)} wins!`, ''];
  }
  return ['', ''];
}
const PIPS_DIE = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const EV_ICON = { ship: '⛵', market: '', guard: '', scholar: '' };
const eventDie = f => f ? `<div class="die ev ev-${f}" style="${f !== 'ship' ? `--gc:${TK[f].color}` : ''}">${f === 'ship' ? '<b>⛵</b>' : '<b class="gate"></b>'}</div>` : '';
const dieHtml = (n, red) => `<div class="die ${red ? 'r' : ''}">${Array.from({ length: 9 }, (_, i) => PIPS_DIE[n].includes(i + 1) ? '<i></i>' : '<span></span>').join('')}</div>`;

// Turn new log entries into sounds and animations.
// a bright ring on a tile that just produced
function tileGlow(pt) {
  const el = document.createElement('div'); el.className = 'tileglow';
  el.style.left = pt.x + 'px'; el.style.top = pt.y + 'px';
  const w = Math.max(36, Math.min(220, (pt.w || 60) * 0.95));
  el.style.width = el.style.height = w + 'px';
  document.body.appendChild(el); setTimeout(() => el.remove(), 1500);
}
// "+2 Timber +1 Wool" under each player who collected
function harvestBadges(v, got) {
  for (const [pid, m] of Object.entries(got)) {
    const chip = document.querySelector(`.pchip[data-p="${pid}"]`); if (!chip) continue;
    const r = chip.getBoundingClientRect(), el = document.createElement('div');
    el.className = 'harvest'; el.style.setProperty('--bc', v.players[pid].color);
    el.innerHTML = Object.entries(m).map(([k, n]) => `<span>+${n}${k === 'gold' ? '💰' : resIcon(k, 18)}</span>`).join('');
    el.style.left = (r.left + r.width / 2) + 'px'; el.style.top = (r.bottom + 4) + 'px';
    document.body.appendChild(el); setTimeout(() => el.remove(), 2600);
  }
}
function playEvents(v, entries) {
  const me = S.me;
  const fresh = { v: new Set(), e: new Set(), h: new Set() };
  let delayAfterDice = 0;
  const chipOf = pid => document.querySelector(`.pchip[data-p="${pid}"]`);
  for (const e of entries) {
    if (e.kind === 'roll') {
      delayAfterDice = 650;
      S.ui.rolling = true;
      rollDice(document.getElementById('boardwrap'), e.dice[0], e.dice[1], () => {
        S.ui.rolling = false;
        const st = document.getElementById('statusdice'); if (st) st.innerHTML = dieHtml(e.dice[0], false) + dieHtml(e.dice[1], true) + (e.event ? eventDie(e.event) : '');
        if (e.dice[0] + e.dice[1] === 7) sfx('seven');
        // resources fly from tiles: glow each producing tile, fly icons to each player, then a summary badge under each player
        let k = 0;
        const got = {};
        for (const hid of e.hexes || []) {
          const hx = v.board.hexes[hid];
          if (!hx || !hx.token) continue;
          const r = TERRAIN[hx.terrain] && TERRAIN[hx.terrain].res;
          const from = hexCenterOnScreen(hid);
          if (from && hid !== v.bandit) tileGlow(from);
          for (const vid of hx.vertices) {
            const b = v.buildings[vid];
            if (!b || hid === v.bandit) continue;
            const n = b.type === 'town' ? 2 : 1;
            const key = r || 'gold';
            (got[b.owner] = got[b.owner] || {})[key] = (got[b.owner][key] || 0) + n;
            const icon = r ? resIcon(r, 34) : '💰';
            if (from) setTimeout(() => floatAt(from.x + (Math.random() - 0.5) * 30, from.y - 30 - (k % 3) * 14, `+${n} ${r ? resIcon(r, 16) : '💰'}`, v.players[b.owner].color), k * 60);
            for (let i = 0; i < n; i++) fly(from, b.owner === me && r ? (document.querySelector(`.rc[data-r="${r}"]`) || chipOf(me)) : chipOf(b.owner), `<span>${icon}</span>`, (k++) * 110);
          }
        }
        if (k) { setTimeout(() => sfx('res'), 600); setTimeout(() => harvestBadges(v, got), 700 + Math.min(k, 8) * 110); }
      });
      sfx('dice');
    } else if (e.kind === 'build') {
      if (e.v !== undefined) fresh.v.add(e.v);
      if (e.e !== undefined) fresh.e.add(e.e);
      if (!e.quiet) setTimeout(() => sfx('build'), delayAfterDice);
    } else if (e.kind === 'buycard') {
      const ch = chipOf(e.pid);
      const r = document.getElementById('boardwrap').getBoundingClientRect();
      fly({ x: r.left + r.width / 2, y: r.top + 20 }, e.pid === me ? document.querySelector('[data-act=openCards]') : ch, '<span>📜</span>');
      sfx('card');
      if (e.secretCard && e.pid === me) toast(`You drew: ${DEV_INFO[e.secretCard].name}`);
      else if (e.pid !== me) floatText(ch, '+📜');
    } else if (e.kind === 'card') {
      sfx('card');
      if (e.pid !== me) toast(e.t);
    } else if (e.kind === 'steal') {
      sfx('steal');
      if (e.hex !== undefined) fresh.h.add(e.hex);
      const from = chipOf(e.from), to = chipOf(e.to);
      if (from && to) { const fr = from.getBoundingClientRect(); fly({ x: fr.left + fr.width / 2, y: fr.top + fr.height / 2 }, to, '<span>🂠</span>'); }
      if (e.secret) {
        const ci = RES_INFO[e.secret] || WARES[e.secret] || (PROG[e.secret] && { icon: '📜', name: PROG[e.secret].name }) || { icon: '🂠', name: 'card' };
        if (e.to === me) toast(`You took 1 ${ci.icon} ${ci.name} from ${pname(e.from)}`);
        if (e.from === me) toast(`${pname(e.to)} took your ${ci.icon} ${ci.name}`, true);
      }
    } else if (e.kind === 'bandit') { if (e.hex !== undefined) fresh.h.add(e.hex); sfx('steal'); }
    else if (e.kind === 'trade') { sfx('trade'); if (e.from !== me && e.to !== me) toast(e.t); else if (e.to === me) toast(e.t); }
    else if (e.kind === 'bonus') { sfx('bonus'); toast(e.t); }
    else if (e.kind === 'discover') { fresh.h.add(e.hex); sfx('reveal'); toast(e.t); }
    else if (e.kind === 'gold') { if (e.pid !== me) floatText(chipOf(e.pid), '+💰'); else sfx('res'); }
    else if (e.kind === 'win') sfx('win');
    else if (e.kind === 'turn' && e.pid === me) { sfx('turn'); buzz(80); turnBanner('Your Turn', 'Roll the dice to begin.'); }
  }
  return fresh;
}

// a big "Your Turn" banner that disappears as soon as the player touches the screen
function turnBanner(title, sub) {
  document.querySelectorAll('.turnban').forEach(e => e.remove());
  const el = document.createElement('div'); el.className = 'turnban';
  el.innerHTML = `<div><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  document.body.appendChild(el);
  const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 250); document.removeEventListener('pointerdown', kill, true); };
  setTimeout(() => document.addEventListener('pointerdown', kill, true), 50);
  setTimeout(kill, 4500);
}
function renderGame() {
  if (S.ui.gesturing) { S.ui.renderPending = true; return; }
  const v = S.view;
  if (!v) return;
  const me = S.me, p = v.players[me];
  const ui = S.ui;
  if (!canBuildNow(v)) { ui.mode = null; ui.buildOpen = false; }
  // a pending placement only survives while it is still legal
  if (ui.pending && ui.pending.seq !== v.seq) ui.pending = null;
  const targets = computeTargets(v);
  const newEntries = v.log.filter(e => e.i > ui.lastLog);
  const firstLoad = ui.lastLog === -1;
  if (newEntries.length) ui.lastLog = Math.max(...v.log.map(e => e.i));
  // prompt chime for discards/setup
  const actors = v.phase === 'discard' ? Object.keys(v.discard || {}).map(Number) : v.phase === 'gold' ? Object.keys(v.goldPick || {}).map(Number) : [myTurnActor(v)];
  const key = actors.includes(me) && v.phase !== 'over' ? `${v.turn}-${v.phase}-${v.setup && v.setup.idx}` : '';
  if (key && key !== ui.promptKey && !firstLoad && ['discard', 'gold', 'extra'].includes(v.phase) || (key && key !== ui.promptKey && v.phase === 'setup' && v.setup.step === 'village' && !firstLoad)) { sfx('turn'); buzz(80); if (v.phase === 'setup') turnBanner('Your Turn', 'Place a village and a road.'); }
  ui.promptKey = key;

  const [st, sub] = statusText(v);
  const mine = v.current === me;
  const phase = v.phase;
  const afford = k => hasRes(p.res, costOf(v, me, k) || COST[k]);
  const build = canBuildNow(v);
  const can = {
    road: build && (afford('road') || (v.rivers && v.rivers.length && hasRes(p.res, COST_BRIDGE))) && p.roadsLeft > 0 && legalRoads(v, me).length > 0,
    ship: build && v.options.voyages && afford('ship') && p.shipsLeft > 0 && legalShips(v, me).length > 0,
    village: build && afford('village') && p.villagesLeft > 0 && legalVillages(v, me, false).length > 0,
    town: build && afford('town') && p.townsLeft > 0 && legalTowns(v, me).length > 0,
    card: build && hasRes(p.res, costOf(v, me, 'card')) && v.deckCount > 0,
    warden: build && v.options.wardens && afford('warden') && p.wardensLeft > 0 && legalWardenSpots(v, me).length > 0,
  };
  const playersHtml = v.players.map(q => {
    const off = S.role === 'host' && H.lobby && H.lobby.seats[q.id] && H.lobby.seats[q.id].type === 'remote' && !H.lobby.seats[q.id].connected;
    const turn = q.id === myTurnActor(v) && phase !== 'over';
    const av = portrait(q.name, q.color, q.kind === 'bot', 80);
    const pts = q.id === me ? q.vpTotal : q.vp;
    return `<button class="pchip pp ${turn ? 'cur' : ''} ${q.id === me ? 'me' : ''}" data-act="playerInfo" data-p="${q.id}" style="--pc:${q.color}">
      <span class="av">${av}</span>
      <span class="pbody"><span class="pn"><span class="pnm">${esc(q.name)}${off ? ' <span class="off">⚠</span>' : ''}</span><span class="vp2"><b>${pts}</b>${ICO_TROPHY}</span></span>
        <span class="pgrid">${isTK(v) ? `<i title="Active knight strength">${ICO_SWORD}${defenseOf(v, q.id)}</i>` : `<i title="Militia played">${ICO_SWORD}${q.knights || 0}</i>`}<i title="Longest road">${ICO_ROAD}${q.longest || 0}</i><i title="Cards in hand">${ICO_CARDS}${q.resCount}</i><i title="${isTK(v) ? 'Progress cards' : 'Fortune cards'}">${ICO_FORT}${isTK(v) ? q.progCount || 0 : q.devCount || 0}</i></span>
</span>
    </button>`;
  }).join('');
  const btn = (k, label) => `<button class="bb ${ui.mode === k ? 'on' : ''}" data-act="mode" data-m="${k}" ${can[k] || ui.mode === k ? '' : 'disabled'}><span class="bi">${pieceIcon(k, p.color, 30)}</span><span class="bl"><b>${label}</b><span class="cst">${costDock(k === 'road' && ui.pending && ui.pending.kind === 'road' ? edgeCost(v, ui.pending.id) : COST[k])}</span></span></button>`;
  const buildBtns = [btn('road', 'Road'), v.options.voyages ? btn('ship', 'Ship') : '', btn('village', 'Village'), btn('town', 'Town'),
    isTK(v) ? `<button class="bb ${ui.mode === 'warden' ? 'on' : ''}" data-act="${p.freeKnight ? 'wardenMode' : 'mode'}" data-m="warden" ${(can.warden || p.freeKnight || ui.mode === 'warden') ? '' : 'disabled'}><span class="bi">${pieceIcon('warden', p.color, 30)}</span><span class="bl"><b>Knight</b><span class="cst">${p.freeKnight ? 'free' : costDock(COST.warden)}</span></span></button>`
      : `<button class="bb" data-act="buyCard" ${can.card ? '' : 'disabled'}><span class="bi">${pieceIcon('card', p.color, 30)}</span><span class="bl"><b class="two">Fortune Card</b><span class="cst">${costDock(costOf(v, me, 'card'))}</span></span></button>`,
    v.options.wardens ? `<button class="bb ${ui.mode === 'warden' ? 'on' : ''}" data-act="openRealm"><span class="bi">${pieceIcon(hasArt('btn_realm') ? 'realm' : 'warden', p.color, 30)}</span><span class="bl"><b>${isTK(v) ? 'Knights &amp; Towns' : 'Realm'}</b><span class="cst rd ${v.raid.pos >= RAID_LEN - 2 ? 'raidhot' : ''}">Raiders ${v.raid.pos}/${RAID_LEN}</span></span></button>` : ''].join('');
  let main;
  if (phase === 'roll' && mine) main = `<button class="btn green big pulse" data-act="roll">🎲<br>Roll</button>`;
  else if (phase === 'extra' && v.extra.queue[0] === me) main = `<button class="btn green big" data-act="endTurn">Pass ▸</button>`;
  else if (phase === 'roadwork' && mine) main = `<button class="btn alt big" data-act="endRoadwork">Skip ▸</button>`;
  else main = `<button class="btn big ${phase === 'main' && mine ? 'gold' : 'alt'}" data-act="endTurn" ${phase === 'main' && mine && !v.offer && !ui.pending ? '' : 'disabled'}>End<br>Turn ▸</button>`;
  const lastLogs = v.log.filter(e => !e.quiet).slice(-3).map(e => `<div class="${e.kind || ''}">${logText(e.t)}</div>`).join('');
  const dice = v.dice ? dieHtml(v.dice[0], false) + dieHtml(v.dice[1], true) + (isTK(v) ? eventDie(v.event) : '') : '';
  const netBadge = S.role === 'client' ? (S.netStatus === 'open' ? '🟢' : '🔴') : S.role === 'host' ? (S.netStatus === 'online' ? '🟢' : '🟡') : '';

  let wrap = document.getElementById('zoomer');
  if (!wrap || !document.querySelector('.game')) {
    $app.innerHTML = `<div class="game ref">
      <div class="boardwrap" id="boardwrap"><div id="zoomer"></div>
        <div id="confirm"></div><div id="banner"></div></div>
      <div class="topbar" id="topbar"><div class="players" id="players"></div><div class="dice" id="statusdice"></div><div class="raidbox" id="raidbox"></div><div class="supply" id="supply"></div></div>
      <div class="topstrip" id="topstrip"></div>
      <div class="botleft" id="botleft"><button class="btn tiny alt menub" data-act="menu" aria-label="Menu">☰</button><button class="btn tiny alt menub helpb" data-act="rules" aria-label="How to Play">i</button></div>
      <div class="handcol resbar" id="handcol"></div>
      <div class="actions" id="side"></div>
      <div class="buildpop" id="buildpop"></div>
      <div class="logdock" id="logdock"></div></div>`;
    wrap = document.getElementById('zoomer');
    setupBoardGestures(document.getElementById('boardwrap'));
    if (window.ResizeObserver) { let roT, last = ''; new ResizeObserver(en => { const r = en[0].contentRect, key = Math.round(r.width) + 'x' + Math.round(r.height); if (key === last) return; last = key; clearTimeout(roT); roT = setTimeout(() => { if (S.screen === 'game') { clampZoom(); renderGame(); } }, 120); }).observe(document.getElementById('boardwrap')); }
  }
  document.getElementById('players').innerHTML = playersHtml;
  const code = S.role !== 'solo' && (H.lobby?.code || C.code) ? esc(H.lobby?.code || C.code) : '';
  const sailBtn = v.options.voyages && phase === 'main' && mine && (ui.mode === 'sail' || movableShips(v, me).length)
    ? `<button class="bb ${ui.mode === 'sail' ? 'on' : ''}" data-act="sail"><span class="bi">${pieceIcon(hasArt('btn_sail') ? 'sail' : 'ship', p.color, 26)}</span><span class="bl"><b>Sail</b><span class="cst">move a ship</span></span></button>` : '';
  if (!ui.rolling) document.getElementById('statusdice').innerHTML = dice;
  const raidTxtUnused = v.options.wardens ? `<button class="info raid ${v.raid.pos >= RAID_LEN - 2 ? 'hot' : ''}" data-act="openRealm">Raiders ${v.raid.pos}/${RAID_LEN} · ${raidStrength(v)} attack vs ${v.players.reduce((a, q) => a + defenseOf(v, q.id), 0)} guard</button>` : '';
  { // no separate status pill: action prompts and the goal ride on the log line
    const quiet = ['Your Turn: Roll!', 'Build, Trade, or End Turn'].includes(st) || !(mine || ui.pending || (phase === 'extra' && v.extra.queue[0] === me) || phase === 'discard' || phase === 'gold' || phase === 'over');
    ui.prompt = quiet ? '' : `<b>${st}</b>${sub ? ` <span class="sub">${sub}</span>` : ''}`;
    ui.promptBtns = `${phase === 'over' ? `<button class="btn tiny gold" data-act="showResult">Results</button>` : ''}${v.offer ? `<button class="btn tiny gold" data-act="viewOffer">Offer</button>` : ''}`;
    document.getElementById('topstrip').innerHTML = ''; }
  { // reference template: dice sit under the active player's panel; raider counters under the panels on the left
    const rb = document.getElementById('raidbox');
    rb.innerHTML = v.options.wardens ? `<button class="rbx ${v.raid.pos >= RAID_LEN - 2 ? 'hot' : ''}" data-act="openRealm"><span class="rtrack">${Array.from({ length: RAID_LEN }, (_, i) => `<i class="${i < v.raid.pos ? 'on' : ''}"></i>`).join('')}<em>${hasArt('sea_raider') ? AIMG('sea_raider', 'rsimg') : '🏴‍☠️'}</em></span><span class="rrow"><b class="hx">${v.players.reduce((a, q) => a + defenseOf(v, q.id), 0)}</b>Active knights</span><span class="rrow"><b class="hx r">${raidStrength(v)}</b>Raider strength</span></button>` : '';
    document.getElementById('supply').innerHTML = supplyHtml(v, me, p.color);
    placeDice(); }
  document.getElementById('handcol').innerHTML = RES.map(k => `<div class="rc ${p.res[k] ? '' : 'zero'}" data-r="${k}" style="--rc:${RES_INFO[k].color}" title="${RES_INFO[k].name}"><div class="ct">${p.res[k]}</div><div class="ic">${resIcon(k, 24)}</div><div class="nm">${RES_INFO[k].name}</div></div>`).join('')
    + (v.options.caravans ? `<div class="rc coin" data-act="openBazaar" style="--rc:#c9961f" title="Coins"><div class="ct">${p.coins}</div><div class="ic">${pieceIcon('coin', '#f4c542', 22)}</div><div class="nm">Coins</div></div>` : '')
    + (v.options.wardens && p.wares ? WARE_KEYS.map(k => `<div class="rc ware ${p.wares[k] ? '' : 'zero'}" data-act="openRealm" style="--rc:${TK[WARES[k].hall].color}" title="${WARES[k].name}"><div class="ct">${p.wares[k] || 0}</div><div class="ic wic">${WARES[k].icon}</div><div class="nm">${WARES[k].name}</div></div>`).join('') : '');
  { const rb = document.getElementById('handcol'); rb.classList.remove('tight', 'tighter'); if (rb.scrollWidth > rb.clientWidth + 1) { rb.classList.add('tight'); if (rb.scrollWidth > rb.clientWidth + 1) rb.classList.add('tighter'); } }
  const buildOn = !!ui.buildOpen && !ui.pending, modeOn = !!ui.mode && ui.mode !== 'sail';
  document.getElementById('side').innerHTML = `
    <button class="ab ${ui.mode === 'sail' ? 'on' : ''}" data-act="sail" ${sailBtn ? '' : 'hidden'}><span class="bi">${pieceIcon(hasArt('btn_sail') ? 'sail' : 'ship', p.color, 30)}</span><span class="al">Sail</span></button>
    <button class="ab" data-act="openCards"><span class="bi">${pieceIcon('card', p.color, 30)}</span><span class="al">Deck</span>${(isTK(v) ? p.prog.length : p.dev.length) ? `<span class="abn">${isTK(v) ? p.prog.length : p.dev.length}</span>` : ''}</button>
    <button class="ab" data-act="openTrade" ${phase === 'main' && mine && !v.offer ? '' : 'disabled'}><span class="bi">${hasArt('btn_trade') ? pieceIcon('trade', p.color, 30) : '⇄'}</span><span class="al">Trade</span></button>
    <button class="ab build ${buildOn || modeOn ? 'on' : ''}" data-act="${modeOn ? 'cancelMode' : 'buildMenu'}"><span class="bi">${modeOn ? '✕' : pieceIcon('village', p.color, 30)}</span><span class="al">${modeOn ? 'Cancel' : 'Build'}</span></button>
    <div class="mainbtn">${main}</div>`;
  const bp = document.getElementById('buildpop');
  bp.className = 'buildpop' + (buildOn ? ' open' : '');
  bp.innerHTML = buildOn ? `<div class="bph">Build <span class="muted">(tap to choose a spot)</span></div>${buildBtns}` : '';
  const logOpen = localStorage.getItem('hx_logOpen') === '1';
  const logLines = v.log.filter(e => !e.quiet).slice(logOpen ? 0 : -1).map(e => `<div class="${e.kind || ''}">${logText(e.t)}</div>`).join('');
  const oldLines = document.querySelector('#logdock .lines.scroll'), atBottom = !oldLines || oldLines.scrollHeight - oldLines.scrollTop - oldLines.clientHeight < 24, keep = oldLines ? oldLines.scrollTop : 0;
  document.getElementById('logdock').innerHTML = `${ui.prompt || ui.promptBtns ? `<div class="lprompt">${ui.prompt}${ui.promptBtns}</div>` : ''}<div class="logbox2 ${logOpen ? 'open' : ''}"><span class="lgoal" title="Points to win">${ICO_TROPHY}${v.options.vpToWin}</span><div class="lines ${logOpen ? 'scroll' : ''}" ${logOpen ? '' : 'data-act="logToggle"'}>${logLines}</div><button class="logtog" data-act="logToggle">${logOpen ? '▼ Less' : '▲ Expand'}</button></div>`;
  const nl = document.querySelector('#logdock .lines.scroll'); if (nl) nl.scrollTop = atBottom ? nl.scrollHeight : keep;
  // after the app was in the background (or a big catch-up burst), skip the backlog of animations
  const quietCatchup = firstLoad || document.hidden || S.ui.resumedAt && Date.now() - S.ui.resumedAt < 1200 || newEntries.filter(e => e.kind === 'roll').length > 1;
  const fresh = quietCatchup ? null : playEvents(v, newEntries);
  const moved = !quietCatchup && newEntries.length && followAction(v, newEntries);
  wrap.classList.toggle('lagpop', !!moved);
  if (moved) { clearTimeout(S.ui.lagT); S.ui.lagT = setTimeout(() => wrap.classList.remove('lagpop'), CAM_MS + 900); }
  wrap.innerHTML = renderBoard(v, {
    ...targets, fit: boardFit(), landscape: window.innerWidth > window.innerHeight, fresh: fresh || undefined, pending: ui.pending, myColor: p.color,
    hotHexes: v.dice && !ui.rolling ? new Set(v.board.hexes.filter(h => h.token === v.dice[0] + v.dice[1] && h.id !== v.bandit).map(h => h.id)) : null,
  });
  applyZoom();
  // confirm bar for a pending placement
  const cf = document.getElementById('confirm');
  if (ui.pending) {
    const pa = ui.pending.action;
    const paid = pa && pa.type === 'stormFort' ? COST.storm : pa && pa.type === 'build' ? (pa.what === 'road' ? edgeCost(v, pa.at) : costOf(v, S.me, pa.what)) : null;
    const costTxt = paid && sumRes(paid) ? '(' + RES.filter(k => paid[k]).map(k => `−${paid[k]} ${RES_INFO[k].name}`).join(', ') + ')' : (['bandit', 'pick', 'kmove'].includes(ui.pending.kind) ? '' : 'free');
    cf.innerHTML = `<div class="confirmbar"><button class="btn green small" data-act="confirmPending">✓ Confirm <span class="cst2">${costTxt}</span></button><button class="btn small" data-act="cancelPending">✕ Cancel</button></div>`;
    // park the buttons right beside the piece being placed
    const g = wrap.querySelector('.ghost') || wrap.querySelector(`g[data-h="${ui.pending.id}"]`);
    const bw = document.getElementById('boardwrap').getBoundingClientRect();
    if (g) {
      const r = g.getBoundingClientRect(), bar = cf.firstChild;
      const w = bar.offsetWidth || 220, h = bar.offsetHeight || 80;
      let x = r.right - bw.left + 10, y = r.top - bw.top + r.height / 2 - h / 2;
      if (x + w > bw.width - 4) x = r.left - bw.left - w - 10;
      x = Math.max(4, Math.min(bw.width - w - 4, x)); y = Math.max(4, Math.min(bw.height - h - 4, y));
      bar.style.left = x + 'px'; bar.style.top = y + 'px';
    }
  } else cf.innerHTML = '';
  const conn = S.role === 'client' && S.netStatus !== 'open' ? `<div class="banner">🔄 Reconnecting to host…</div>` : '';
  document.getElementById('banner').innerHTML = conn;
}

// ---------------- board gestures ----------------
// The board fills the whole screen (panels float on top); fit leaves room for them.
function boardFit() {
  const bw = document.getElementById('boardwrap');
  if (!bw) return null;
  const R0 = bw.getBoundingClientRect(), W = bw.clientWidth, H = bw.clientHeight;
  const box = id => { const e = document.getElementById(id); return e && e.offsetParent ? e.getBoundingClientRect() : null; };
  const pl = box('topbar'), bar = box('handcol'), act = box('side'), lg = box('logdock');
  // The board fills the table between the player panels and the bottom bar, with a strip of table showing
  // below it so the last row of sea is never hidden under the log, the buttons or the bar.
  const T = (pl ? pl.bottom : 0) - R0.top + 4;
  const lowest = Math.min(bar ? bar.top : R0.bottom, lg ? lg.top : R0.bottom, act ? act.top : R0.bottom) - 6;
  return { W, H, L: 4, R: 4, T, B: Math.max(4, R0.bottom - lowest) };
}
// Zoom works on the SVG viewBox, so the board stays sharp at any zoom.
// During a gesture the drawn board is only moved with a GPU transform (no redraw); the viewBox is committed when the gesture ends.
let committed = null, rafId = 0;
function previewZoom() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    const svg = document.querySelector('#zoomer svg');
    if (!svg || !committed) return applyZoom();
    const z = S.ui.zoom, r = z.k / committed.k;
    // once the view drifts past the painted margin (or the zoom changes a lot), repaint at the new view mid-gesture
    // so a long pan never shows unpainted table; throttled so pinching stays smooth
    const dx = Math.abs(z.x - r * committed.x), dy = Math.abs(z.y - r * committed.y);
    const lim = committed.m * 0.6;
    const drift = (committed.m === 0 && r > 1.08) || r > 1.7 || r < 0.6 || (committed.m > 0 && (dx > lim * committed.W || dy > lim * committed.H));
    if (drift && Date.now() - (S.ui.lastRecommit || 0) > 220) {
      S.ui.lastRecommit = Date.now();
      applyZoom();
      const zw = document.getElementById('zoomer');
      committed = { ...S.ui.zoom, m: S.ui.overscan || 0, W: zw ? zw.clientWidth : 0, H: zw ? zw.clientHeight : 0 };
      svg.style.willChange = 'transform';
      return;
    }
    // the svg is drawn bigger than the screen (overscan) so panning shows board that is already painted
    const ox = -committed.m * committed.W, oy = -committed.m * committed.H;
    svg.style.transformOrigin = '0 0';
    svg.style.transform = `translate3d(${(z.x - r * committed.x + ox * (r - 1)).toFixed(2)}px, ${(z.y - r * committed.y + oy * (r - 1)).toFixed(2)}px, 0) scale(${r.toFixed(4)})`;
  });
}
function gestureStart() { S.ui.userZoomAt = Date.now(); if (!S.ui.gesturing) { S.ui.gesturing = true; const zw = document.getElementById('zoomer'); committed = { ...S.ui.zoom, m: S.ui.overscan || 0, W: zw ? zw.clientWidth : 0, H: zw ? zw.clientHeight : 0 }; const svg = document.querySelector('#zoomer svg'); if (svg) svg.style.willChange = 'transform'; } }
function gestureEnd() {
  if (!S.ui.gesturing) return;
  S.ui.gesturing = false; committed = null;
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  if (S.ui.renderPending) { S.ui.renderPending = false; renderGame(); } else applyZoom();
}
// Camera follows what other players do on the board, then returns to the whole board on your turn.
let camAnim = 0;
function animateZoom(to, ms = 480) {
  cancelAnimationFrame(camAnim);
  const from = { ...S.ui.zoom }, t0 = performance.now();
  const step = t => {
    if (S.ui.gesturing) return;
    const a = Math.min(1, (t - t0) / ms), e = a < .5 ? 2 * a * a : 1 - Math.pow(-2 * a + 2, 2) / 2;
    S.ui.zoom = { k: from.k + (to.k - from.k) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
    if (a >= 1) { S.ui.zoom = { ...to }; applyZoom(); return; }
    const svg = document.querySelector('#zoomer svg');
    if (!committed && svg) { const zw = document.getElementById('zoomer'); committed = { ...from, m: S.ui.overscan || 0, W: zw.clientWidth, H: zw.clientHeight }; S.ui.camCommit = true; }
    previewZoom();
    camAnim = requestAnimationFrame(step);
  };
  camAnim = requestAnimationFrame(t => { step(t); });
  setTimeout(() => { if (S.ui.camCommit && !S.ui.gesturing) { S.ui.camCommit = false; committed = null; applyZoom(); } }, ms + 60);
}
// Where on the board an action happens: { v } corner, { e } edge, or { hex }.
const EDGE_BUILDS = new Set(['road', 'ship', 'bridge', 'caravan']), VERTEX_BUILDS = new Set(['village', 'town', 'warden', 'promote', 'rally', 'wall', 'knight']);
function actionSpot(a) {
  if (!a) return null;
  if (a.type === 'placeVillage') return { v: a.vertex };
  if (a.type === 'placeRoad' || a.type === 'placeShip') return { e: a.edge };
  if (a.type === 'moveBandit') return { hex: a.hex };
  if (a.type === 'build' && typeof a.at === 'number') return EDGE_BUILDS.has(a.what) ? { e: a.at } : VERTEX_BUILDS.has(a.what) ? { v: a.at } : null;
  return null;
}
const CAM_MS = 600;
// Slide the camera so a spot is in view, keeping the player's own zoom. Returns true if the camera moves.
function panToSpot(v, spot) {
  if (!spot || !S.settings.follow || S.ui.gesturing || S.screen !== 'game' || !document.getElementById('zoomer')) return false;
  const z = S.ui.zoom;
  if (z.k <= 1.001) return false; // whole board already in view
  if (S.ui.userZoomAt && Date.now() - S.ui.userZoomAt < 6000) return false;
  const B = v.board, hs = spot.v !== undefined ? B.vertices[spot.v]?.hexes : spot.e !== undefined ? B.edges[spot.e]?.hexes : [spot.hex];
  if (!hs) return false;
  const pts = hs.map(h => hexCenterOnScreen(h)).filter(Boolean);
  if (!pts.length) return false;
  const zw = document.getElementById('zoomer'), R = zw.getBoundingClientRect();
  const px = pts.reduce((a, p) => a + p.x, 0) / pts.length - R.left, py = pts.reduce((a, p) => a + p.y, 0) / pts.length - R.top;
  const W = zw.clientWidth, H = zw.clientHeight;
  if (px > W * 0.2 && px < W * 0.8 && py > H * 0.2 && py < H * 0.8) return false; // already comfortably on screen
  const K = z.k, p0x = (px - z.x) / K, p0y = (py - z.y) / K;
  animateZoom({ k: K, x: Math.min(0, Math.max(W - W * K, W / 2 - p0x * K)), y: Math.min(0, Math.max(H - H * K, H / 2 - p0y * K)) }, CAM_MS);
  return true;
}
// After the fact (moves from other phones): look at the newest action by someone else.
function followAction(v, entries) {
  const me = S.me;
  const e = [...entries].reverse().find(x => (x.pid !== undefined ? x.pid !== me : x.to !== undefined ? x.to !== me : x.kind === 'bandit') && (x.v !== undefined || x.e !== undefined || x.hex !== undefined));
  return !!e && panToSpot(v, e.v !== undefined ? { v: e.v } : e.e !== undefined ? { e: e.e } : { hex: e.hex });
}
function applyZoom() {
  const z = S.ui.zoom, svg = document.querySelector('#zoomer svg');
  if (!svg) return;
  svg.style.transform = ''; svg.style.willChange = '';
  const [vx, vy, vw, vh] = svg.dataset.vb.split(' ').map(Number);
  const zw = document.getElementById('zoomer');
  const W = (zw && zw.clientWidth) || 1, H = (zw && zw.clientHeight) || 1;
  // zoomed in: paint half a screen extra on every side so a pan never reveals undrawn board
  const m = z.k > 1.001 ? 0.5 : 0;
  S.ui.overscan = m;
  svg.style.left = svg.style.top = `${-m * 100}%`;
  svg.style.width = svg.style.height = `${(1 + 2 * m) * 100}%`;
  const x0 = vx - (z.x / z.k) * (vw / W), y0 = vy - (z.y / z.k) * (vh / H), w0 = vw / z.k, h0 = vh / z.k;
  svg.setAttribute('viewBox', `${x0 - m * w0} ${y0 - m * h0} ${w0 * (1 + 2 * m)} ${h0 * (1 + 2 * m)}`);
}
function clampZoom() {
  const z = S.ui.zoom, wrap = document.getElementById('zoomer');
  z.k = Math.max(1, Math.min(4, z.k));
  if (!wrap) return;
  const w = wrap.clientWidth, h = wrap.clientHeight;
  z.x = Math.min(0, Math.max(w - w * z.k, z.x));
  z.y = Math.min(0, Math.max(h - h * z.k, z.y));
}
function zoomAt(cx, cy, f) {
  const z = S.ui.zoom;
  const nk = Math.max(1, Math.min(4, z.k * f));
  z.x = cx - (cx - z.x) * (nk / z.k); z.y = cy - (cy - z.y) * (nk / z.k); z.k = nk;
  clampZoom(); applyZoom();
}
function zoomOrigin() {
  const w = document.getElementById('boardwrap').getBoundingClientRect(), z = document.getElementById('zoomer');
  return { left: w.left + z.offsetLeft, top: w.top + z.offsetTop };
}
function setupBoardGestures(el) {
  const pts = new Map();
  let start = null, moved = false, pinch = null, lastTap = 0;
  S.ui.resetGesture = () => { pts.clear(); start = null; pinch = null; moved = false; };
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    el.setPointerCapture && el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, zx: S.ui.zoom.x, zy: S.ui.zoom.y, t: Date.now() }; moved = false; }
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const r = zoomOrigin();
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: S.ui.zoom.k, cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top, zx: S.ui.zoom.x, zy: S.ui.zoom.y };
      moved = true;
    }
  });
  el.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && pinch) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const nk = Math.max(1, Math.min(4, pinch.k * d / pinch.d));
      const z = S.ui.zoom;
      z.x = pinch.cx - (pinch.cx - pinch.zx) * (nk / pinch.k); z.y = pinch.cy - (pinch.cy - pinch.zy) * (nk / pinch.k); z.k = nk;
      gestureStart(); clampZoom(); previewZoom();
    } else if (pts.size === 1 && start) {
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.abs(dx) + Math.abs(dy) > 10) moved = true;
      if (moved && S.ui.zoom.k > 1) { gestureStart(); S.ui.zoom.x = start.zx + dx; S.ui.zoom.y = start.zy + dy; clampZoom(); previewZoom(); }
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 1) { const [r] = [...pts.values()]; start = { x: r.x, y: r.y, zx: S.ui.zoom.x, zy: S.ui.zoom.y, t: Date.now() }; moved = true; }
    if (pts.size === 0) {
      if (!moved && start) {
        const now = Date.now();
        if (S.ui.buildOpen) { S.ui.buildOpen = false; start = null; gestureEnd(); renderGame(); return; }
        const hit = tapTarget(e.clientX, e.clientY);
        if (hit && hit.act) boardTap(hit.act);
        else if (hit && hit.info) showInfo(hit.info, e.clientX, e.clientY);
        else if (now - lastTap < 300) { S.ui.zoom = { k: 1, x: 0, y: 0 }; applyZoom(); }
        lastTap = now;
      }
      start = null;
      gestureEnd();
    }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', e => { pts.delete(e.pointerId); pinch = null; if (!pts.size) { start = null; gestureEnd(); } else { const [r] = [...pts.values()]; start = { x: r.x, y: r.y, zx: S.ui.zoom.x, zy: S.ui.zoom.y, t: Date.now() }; moved = true; } });
  let wheelT = 0;
  el.addEventListener('wheel', e => {
    e.preventDefault(); const r = zoomOrigin(); gestureStart();
    const z = S.ui.zoom, cx = e.clientX - r.left, cy = e.clientY - r.top, nk = Math.max(1, Math.min(4, z.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
    z.x = cx - (cx - z.x) * (nk / z.k); z.y = cy - (cy - z.y) * (nk / z.k); z.k = nk; clampZoom(); previewZoom();
    clearTimeout(wheelT); wheelT = setTimeout(gestureEnd, 160);
  }, { passive: false });
}
function setPending(p) { S.ui.pending = { ...p, seq: S.view.seq }; sfx('tap'); renderGame(); }
// What did a tap land on? Placement targets win; otherwise the topmost piece or tile gets an info popup.
function tapTarget(x, y) {
  const v = S.view, stack = document.elementsFromPoint(x, y).filter(el => el.closest('#zoomer'));
  const banditMove = v && ((v.phase === 'bandit' && v.current === S.me) || (v.phase === 'pick' && v.pick && v.pick.pid === S.me && v.pick.kind === 'hex'));
  for (const el of stack) {
    const a = el.closest('[data-fort],[data-wv],[data-v],[data-e]');
    if (a) return { act: a };
    if (banditMove) { const h = el.closest('[data-h]'); if (h) return { act: h }; }
  }
  if (S.ui.mode || S.ui.pending) return null;
  for (const el of stack) { const i = el.closest('[data-i]'); if (i) return { info: i.dataset.i }; }
  for (const el of stack) { const h = el.closest('[data-h]'); if (h) return { info: 'hex:' + h.dataset.h }; }
  return null;
}
const ART_OR = (n, emoji) => hasArt(n) ? `<img src="${artUrl(n)}" alt="">` : `<span class="ie">${emoji}</span>`;
function infoFor(key) {
  const v = S.view; if (!v) return null;
  const [kind, raw] = key.split(':'), id = +raw, B = v.board;
  const who = pid => `<b style="color:${v.players[pid].color === '#f1ede2' ? '#8a7a5a' : v.players[pid].color}">${pname(pid)}</b>`;
  const odds = n => [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1][n] || 0;
  if (kind === 'village' || kind === 'town') {
    const b = v.buildings[id]; if (!b) return null;
    const c = colorIdOf(v.players[b.owner].color);
    const res = B.vertices[id].hexes.map(h => B.hexes[h]).filter(h => h.token).map(h => `${TERRAIN[h.terrain] ? TERRAIN[h.terrain].name : 'Gold'} ${h.token}`).join(', ');
    return { img: ART_OR(`${kind}_${c}`, kind === 'town' ? '🏰' : '🏠'), title: `${kind === 'town' ? 'Town' : 'Village'}`, body: `Owned by ${who(b.owner)}. Worth ${kind === 'town' ? 2 : 1} point${kind === 'town' ? 's' : ''}.
      When a touching tile's number is rolled, it collects ${kind === 'town' ? 2 : 1} of that resource.${res ? ` Touches: ${res}.` : ''}
      ${kind === 'village' ? ` Upgrade it to a town for ${costHtml(COST.town)}.` : ''}${v.options.wardens && kind === 'town' ? ' Towns draw raiders (each town adds 1 to their strength) and make cloth, paper or coin on pasture, forest and mountains.' : ''}${b.metro ? ` <b>${TK[b.metro].name} Metropolis</b> (+2 points, safe from raiders).` : ''}${b.wall ? ' <b>Town wall:</b> raises its owner\'s hand limit on a 7 by 2.' : ''}` };
  }
  if (kind === 'road' || kind === 'ship') {
    const owner = kind === 'road' ? v.roads[id] : v.ships[id]; if (owner === undefined) return null;
    const c = colorIdOf(v.players[owner].color);
    return { img: ART_OR(`${kind}_${c}`, kind === 'road' ? '🛤️' : '⛵'), title: kind === 'road' ? 'Road' : 'Ship', body: `Owned by ${who(owner)}. ${kind === 'road' ? 'Roads link your buildings; new villages must sit on one.' : 'Ships carry your network across the sea to other islands. An unused ship at the end of a line can Set Sail to a new spot.'}
      The longest unbroken line of 5+ roads${v.options.voyages ? ' and ships' : ''} earns <b>Longest Highway</b> (+2 points). ${who(owner)}'s longest line: <b>${v.players[owner].longest || 0}</b>.` };
  }
  if (kind === 'bandit') return { img: ART_OR('bandit', '🥷'), title: 'The Bandit', body: `A thief who sits on one land tile. That tile produces nothing while he's there.
    Rolling a 7 or playing a Militia card moves him, and the mover steals 1 random card from a player with a building beside his new tile.${v.options.wardens ? ' An active knight touching his tile can chase him off.' + (robberLocked(v) ? ' He stays in the desert until the raiders first land.' : '') : ''}` };
  if (kind === 'trader' && v.merchant) { const r = TERRAIN[v.board.hexes[v.merchant.hex].terrain].res; return { img: '🧑‍💼', title: 'The Trader', body: `Placed by ${who(v.merchant.pid)}, who trades ${r ? RES_INFO[r].name : 'this tile\'s resource'} 2:1 with the bank and scores 1 point while holding him. Another player can take him with a Trader card.` }; }
  if (kind === 'raider') return { img: ART_OR('sea_raider', '🏴‍☠️'), title: 'The Sea Raider', body: 'The bandit of the sea. When a 7 is rolled you may move him to a sea tile instead of the bandit. No one can build or move ships beside him, and the mover steals 1 card from a ship owner next to him.' };
  if (kind === 'warden') {
    const w = v.wardens[id]; if (!w) return null;
    return { img: ART_OR(`warden${w.active ? '_active' : ''}_${colorIdOf(v.players[w.owner].color)}`, '🪖'), title: KNIGHT_NAMES[w.rank], body: `Owned by ${who(w.owner)}. ${w.active ? 'Active: adds ' + w.rank + ' to the defense when the raiders land.' : 'Inactive: activate it (1 grain) so it counts against the raiders.'}
      Knights block other players' roads through this corner. An active knight can ride along its owner's roads, push out a weaker knight, or chase the bandit off a tile it touches. Every knight goes inactive after a raid.` };
  }
  if (kind === 'hamlet') { const hm = (v.hamlets || []).find(q => q.v === id); return { img: ART_OR('weaver_hamlet', '🏡'), title: 'Weaver Hamlet', body: `When <b>${hm ? hm.token : '?'}</b> is rolled, everyone with a building on or beside this hamlet, or a ship touching it, gets 1 cloth. Every 2 cloth is worth 1 point.` }; }
  if (kind === 'fort') { const f = (v.forts || []).find(q => q.v === id); return { img: ART_OR('pirate_fort', '🏯'), title: 'Pirate Fort', body: `Hits: <b>${f ? f.hits : 0}/2</b>. With a ship touching it, storm it once a turn for ${costHtml(COST.storm)}: roll 4 or more to land a hit. The second hit captures it as your own village, plus 2 resources of plunder.` }; }
  if (kind === 'castaway') return { img: ART_OR('castaway', '🆘'), title: 'Stranded Crew', body: 'Reach this corner with a ship, road or village to rescue the crew. Each rescue is worth 1 point.' };
  if (kind === 'oasis') return { img: ART_OR('oasis', '🌴'), title: 'The Oasis', body: `Caravans start here. Send a camel along the next edge of the line for ${costHtml(COST.caravan)}. Every building beside a new camel earns its owner 1 coin. Whoever sends the most camels (3+) is <b>Caravan Master</b> (+1 point).` };
  if (kind === 'camel') { const by = (v.camelBy || [])[id]; return { img: ART_OR(`camel_${by != null ? colorIdOf(v.players[by].color) : 'red'}`, '🐪'), title: 'Caravan Camel', body: `${by != null ? `Sent by ${who(by)}. ` : ''}Each camel pays 1 coin to the owners of buildings beside it. Coins buy any resource at the bazaar (2 coins each).` }; }
  if (kind === 'harbor') { const hb = B.harbors[id]; if (!hb) return null; return { img: hb.type === 'any' ? ART_OR('harbor_badge', '⚓') : resIcon(hb.type, 40), title: hb.type === 'any' ? '3:1 Harbor' : `${RES_INFO[hb.type].name} Harbor`, body: hb.type === 'any' ? 'Own a building on one of its two corners and you can trade any 3 matching resources for 1 of your choice.' : `Own a building on one of its two corners and you can trade 2 ${RES_INFO[hb.type].name.toLowerCase()} for 1 of anything.` }; }
  if (kind === 'hex') {
    const h = B.hexes[id]; if (!h) return null;
    if (h.terrain === 'sea') return { img: ART_OR('ocean_tile', '🌊'), title: 'Sea', body: v.options.voyages ? 'Ships sail along the edges of sea tiles.' : 'Open water around the island.' };
    if (h.terrain === 'fog') return { img: ART_OR('tile_mist', '🌫️'), title: 'Mist', body: 'Unexplored. Build a road or ship next to it to reveal what lies beneath.' };
    const t = TERRAIN[h.terrain], resName = h.terrain === 'gold' ? 'any resource you choose' : t && t.res ? RES_INFO[t.res].name : null;
    return { img: ART_OR('tile_' + h.terrain, '⬢'), title: h.terrain === 'gold' ? 'Gold Field' : t ? t.name : 'Tile',
      body: resName ? `Produces <b>${resName}</b> when <b>${h.token}</b> is rolled (${odds(h.token)} in 36 rolls). Each touching village collects 1, each town 2.${h.id === v.bandit ? ' <b>The bandit is here, so it produces nothing.</b>' : ''}` : `Produces nothing.${h.id === v.bandit ? ' The bandit is here.' : ''}` };
  }
  return null;
}
function showInfo(key, x, y) {
  const inf = infoFor(key); if (!inf) return;
  hideInfo();
  const d = document.createElement('div');
  d.className = 'infopop';
  d.innerHTML = `<div class="ipimg">${inf.img}</div><div class="iptx"><b>${inf.title}</b><div>${inf.body}</div></div>`;
  document.body.appendChild(d);
  const r = d.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  d.style.left = Math.max(6, Math.min(W - r.width - 6, x - r.width / 2)) + 'px';
  d.style.top = (y - r.height - 18 > 50 ? y - r.height - 18 : Math.min(H - r.height - 6, y + 18)) + 'px';
  sfx('tap');
  setTimeout(() => document.addEventListener('pointerdown', hideInfo, { once: true, capture: true }), 0);
}
function hideInfo() { document.querySelectorAll('.infopop').forEach(e => e.remove()); }
function boardTap(el) {
  const v = S.view, me = S.me;
  if (!v) return;
  const pend = S.ui.pending;
  if (el.dataset.fort !== undefined) {
    const fv = +el.dataset.fort;
    if (pend && pend.kind === 'fort' && pend.id === fv) return ACT.confirmPending();
    return setPending({ kind: 'fort', id: fv, action: { type: 'stormFort', at: fv }, label: 'Storm the pirate fort? Roll 4+ to land a hit; 2 hits take it.' });
  }
  if (el.dataset.wv !== undefined) { S.ui.modal = 'realm'; S.ui.md = { sel: +el.dataset.wv }; sfx('tap'); return renderModal(); }
  if (el.dataset.v !== undefined) {
    const vid = +el.dataset.v;
    if (pend && pend.id === vid && (pend.kind === 'village' || pend.kind === 'town' || pend.kind === 'warden' || pend.kind === 'wall')) return ACT.confirmPending();
    if (v.phase === 'pick' && v.pick && v.pick.pid === me) { if (pend && pend.id === vid && pend.kind === 'pick') return ACT.confirmPending(); return setPending({ kind: 'pick', id: vid, action: { type: 'pickTarget', id: vid }, label: 'Push out this knight?' }); }
    if (S.ui.mode === 'kmove') { if (pend && pend.id === vid && pend.kind === 'kmove') return ACT.confirmPending(); return setPending({ kind: 'kmove', id: vid, action: { type: 'moveKnight', from: S.ui.kFrom, to: vid }, label: v.wardens[vid] ? 'Push out the rival knight?' : 'Ride the knight here?' }); }
    if (S.ui.mode === 'warden') return setPending({ kind: 'warden', id: vid, action: { type: 'build', what: 'warden', at: vid }, label: isTK(v) ? 'Post a knight here?' : 'Station a warden here?' });
    if (v.phase === 'setup') return setPending({ kind: 'village', id: vid, action: { type: 'placeVillage', vertex: vid }, label: 'Place your village here?' });
    if (S.ui.mode === 'village') return setPending({ kind: 'village', id: vid, action: { type: 'build', what: 'village', at: vid }, label: 'Build a village here?' });
    if (S.ui.mode === 'wall') return setPending({ kind: 'wall', id: vid, action: { type: 'build', what: 'wall', at: vid }, label: 'Build a palisade around this town?' });
    if (S.ui.mode === 'town') return setPending({ kind: 'town', id: vid, action: { type: 'build', what: 'town', at: vid }, label: 'Upgrade to a town?' });
  } else if (el.dataset.e !== undefined) {
    const eid = +el.dataset.e, kind = el.dataset.k || 'road';
    if (pend && pend.id === eid && pend.kind === kind) return ACT.confirmPending();
    if (v.phase === 'pick' && v.pick && v.pick.pid === me) { if (pend && pend.id === eid && pend.kind === 'pick') return ACT.confirmPending(); return setPending({ kind: 'pick', id: eid, action: { type: 'pickTarget', id: eid }, label: 'Remove this road?' }); }
    if (v.phase === 'setup') return setPending(kind === 'ship' ? { kind: 'ship', id: eid, action: { type: 'placeShip', edge: eid }, label: 'Launch your ship here?' } : { kind: 'road', id: eid, action: { type: 'placeRoad', edge: eid }, label: 'Place your road here?' });
    if (v.phase === 'roadwork') return setPending({ kind, id: eid, action: { type: kind === 'ship' ? 'placeShip' : 'placeRoad', edge: eid }, label: `Place a free ${kind} here?` });
    if (S.ui.mode === 'caravan' && kind === 'camel') return setPending({ kind: 'camel', id: eid, action: { type: 'build', what: 'caravan', at: eid }, label: 'Send a caravan here?' });
    if (S.ui.mode === 'road') return setPending({ kind: 'road', id: eid, action: { type: 'build', what: 'road', at: eid }, label: (v.rivers || []).includes(eid) ? 'Build a bridge here?' : 'Build a road here?' });
    if (kind === 'sailfrom') { S.ui.sailFrom = eid; sfx('tap'); return renderGame(); }
    if (S.ui.mode === 'sail' && kind === 'ship') return setPending({ kind: 'ship', id: eid, action: { type: 'moveShip', from: S.ui.sailFrom, to: eid }, label: 'Sail this ship here?' });
    if (S.ui.mode === 'ship') return setPending({ kind: 'ship', id: eid, action: { type: 'build', what: 'ship', at: eid }, label: 'Launch a ship here?' });
  } else if (el.dataset.h !== undefined) {
    if (v.phase === 'pick' && v.pick && v.pick.pid === me) {
      const hid = +el.dataset.h;
      if (!v.pick.targets.includes(hid)) { sfx('bad'); return toast('Pick a glowing tile', true); }
      if (pend && pend.kind === 'pick' && pend.id === hid) return ACT.confirmPending();
      return setPending({ kind: 'pick', id: hid, action: { type: 'pickTarget', id: hid }, label: v.pick.card === 'trader' ? 'Put the Trader here?' : v.pick.first === null ? 'Swap this token?' : 'Swap with this one?' });
    }
    if (v.phase !== 'bandit' || v.current !== me) return;
    const hid = +el.dataset.h;
    const t = computeTargets(v);
    if (!t.hexTargets || !t.hexTargets.has(hid)) { sfx('bad'); return toast('The bandit can\'t go there', true); }
    if (pend && pend.kind === 'bandit' && pend.id === hid) return ACT.confirmPending();
    const sea = v.board.hexes[hid].terrain === 'sea';
    setPending({ kind: 'bandit', id: hid, label: sea ? 'Send the sea raider here?' : 'Move the bandit here?' });
  }
}

// ---------------- modals ----------------
function forcedModal(v) {
  if (!v || S.screen !== 'game') return null;
  if (v.phase === 'over') return S.ui.overHidden ? null : 'over';
  if (v.phase === 'discard' && v.discard && S.me in v.discard) return 'discard';
  if (v.phase === 'gold' && v.goldPick && S.me in v.goldPick) return 'gold';
  if (v.phase === 'pick' && v.pick && v.pick.kind === 'hand' && v.pick.pid === S.me) return 'peek';
  if (isTK(v) && v.players[S.me] && v.players[S.me].trim) return 'cards';
  const o = v.offer;
  if (o && o.from !== S.me && (!o.to || o.to.includes(S.me)) && !(S.me in o.responses) && S.ui.dismissedOffer !== o.id) return 'incoming';
  if (o && o.from === S.me && S.ui.dismissedOffer !== o.id) return 'myOffer';
  return null;
}
function renderModal() {
  const v = S.view;
  const forced = forcedModal(v);
  let m = forced && !['steal', 'menu', 'rules', 'log', 'xinfo'].includes(S.ui.modal) ? forced : S.ui.modal;
  if (m === 'viewOffer') m = v && v.offer ? (v.offer.from === S.me ? 'myOffer' : 'viewOffer') : null;
  if (m === 'steal' && !(v && v.phase === 'bandit' && v.current === S.me)) { S.ui.modal = null; S.ui.md = {}; m = forced; }
  if (!m) { $modal.className = 'hidden'; $modal.innerHTML = ''; return; }
  $modal.className = '';
  const fn = MODALS[m];
  if (!fn) { S.ui.modal = null; $modal.className = 'hidden'; return; }
  // keep transient modal inputs
  $modal.innerHTML = `<div class="card m-${m}">${fn(v)}</div>`;
}
function wstepper(k, val, max) {
  return `<div class="stepper"><div class="ic wic">${WARES[k].icon}</div><div class="v">${val}</div>
    <div class="row"><button data-act="discStep" data-k="${k}" data-d="-1">−</button><button data-act="discStep" data-k="${k}" data-d="1" ${val >= max ? 'disabled' : ''}>+</button></div><div class="have">have ${max}</div></div>`;
}
function stepper(k, val, max, act, extra = '') {
  return `<div class="stepper"><div class="ic">${resIcon(k, 20)}</div><div class="v">${val}</div>
    <div class="row"><button data-act="${act}" data-k="${k}" data-d="-1">−</button><button data-act="${act}" data-k="${k}" data-d="1" ${max !== null && val >= max ? 'disabled' : ''}>+</button></div>${extra}</div>`;
}
const TILE_OF = { timber: 'tile_forest', clay: 'tile_hills', wool: 'tile_pasture', grain: 'tile_fields', ore: 'tile_mountains' };
const ICO_HIDE = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 20L20 4"/></svg>';
// ---------- Towns & Knights panels ----------
const WARE_KEYS = ['yarn', 'parchment', 'steel'];
const wareChip = (k, n) => `<span class="chip wchip">${WARES[k].icon}${n > 1 ? '×' + n : ''}</span>`;
function tkRealm(v) {
  const p = v.players[S.me], me = S.me;
  const build = canBuildNow(v), mainMine = v.phase === 'main' && v.current === me;
  const str = raidStrength(v), tot = v.players.reduce((a, q) => a + defenseOf(v, q.id), 0);
  const ws = myWardens(v, me).sort((a, b) => (a.v === S.ui.md.sel ? -1 : 0) - (b.v === S.ui.md.sel ? -1 : 0));
  const chase = new Set(chaseTargets(v, me));
  const maxR = wardenMaxRank(v, me);
  const cP = costOf(v, me, 'promote'), cK = costOf(v, me, 'warden');
  const wRows = ws.map(w => {
    const canAct = mainMine && canKnightAct(v, w);
    const moves = canAct ? knightMoveTargets(v, me, w.v) : [];
    return `<div class="dev ${w.v === S.ui.md.sel ? 'sel' : ''}"><div class="art"><svg width="38" height="38" viewBox="-22 -26 44 46">${wardenShape(p.color, w.rank, w.active)}</svg></div>
    <div class="d"><b>${KNIGHT_NAMES[w.rank]}</b> (strength ${w.rank}) ${w.active ? (w.actTurn === v.turn ? '· Active from next turn' : '· Active') : '· Inactive'}</div>
    <div class="row" style="gap:4px;flex-wrap:wrap;justify-content:flex-end">
      ${!w.active ? `<button class="btn small" data-act="wAct" data-w="rally" data-at="${w.v}" ${build && hasRes(p.res, COST.rally) ? '' : 'disabled'}>Activate ${costHtml(COST.rally)}</button>` : ''}
      ${w.rank < 3 ? `<button class="btn small alt" data-act="wAct" data-w="promote" data-at="${w.v}" ${build && w.rank < maxR && w.promoted !== v.turn && knightCount(v, me, w.rank + 1) < 2 && hasRes(p.res, cP) ? '' : 'disabled'}>Promote ${p.freePromote ? '(free)' : costHtml(cP)}</button>` : ''}
      ${canAct ? `<button class="btn small gold" data-act="kMove" data-at="${w.v}" ${moves.length ? '' : 'disabled'}>Move</button>` : ''}
      ${chase.has(w.v) && !robberLocked(v) ? `<button class="btn small gold" data-act="wChase" data-at="${w.v}" ${mainMine ? '' : 'disabled'}>Chase Bandit</button>` : ''}
    </div></div>`; }).join('');
  const myTown = Object.values(v.buildings).some(b => b.owner === me && b.type === 'town');
  const tracks = Object.entries(TK).map(([k, T]) => {
    const lvl = p.halls[k], m = v.metro && v.metro[k], wk = T.ware;
    const cost = Math.max(0, lvl + 1 - (p.hoist === v.turn ? 1 : 0));
    const pips = [1, 2, 3, 4, 5].map(i => `<span class="hp ${i <= lvl ? 'on' : ''}" title="${T.levels[i - 1]}">${i}</span>`).join('');
    const others = v.players.filter(q => q.id !== me && q.halls[k]).map(q => `<span style="color:${q.color}">${esc(q.name)} ${q.halls[k]}</span>`).join(' · ');
    const gate = lvl ? `draws on red 1–${Math.min(6, lvl + 1)}` : 'no draws yet';
    return `<div class="dev tk" style="--tc:${T.color}"><div class="art tkart">${WARES[wk].icon}</div><div class="d"><b style="color:${T.color}">${T.name}</b> ${pips}${m ? ` <span class="muted">Metropolis: ${esc(v.players[m.pid].name)}</span>` : ''}<br>
      <span class="muted">${lvl ? T.levels[lvl - 1] + ' · ' : ''}${gate}${lvl >= 3 ? ` · <b>${T.ability}:</b> ${T.abilityDesc}` : ` · Level 3: ${T.ability}`}</span>${others ? `<br><small>${others}</small>` : ''}</div>
      ${lvl < 5 ? `<button class="btn small" data-act="hallUp" data-h="${k}" ${build && myTown && (p.wares[wk] || 0) >= cost ? '' : 'disabled'}>${T.levels[lvl]} ${cost ? WARES[wk].icon + '×' + cost : 'free'}</button>` : ''}</div>`;
  }).join('');
  return `<h3>⚔️ Knights &amp; Towns</h3>
    <p class="muted" style="margin:0 0 6px">Raider ship: <b>${v.raid.pos}/${RAID_LEN}</b>. They attack with <b>${str}</b> (one per town) against <b>${tot}</b> active knight strength.${robberLocked(v) ? ' The bandit waits in the desert until the first attack.' : ''}</p>
    <div class="row" style="margin-bottom:6px"><b class="grow">Your Knights (${ws.length}/6)</b><button class="btn small green" data-act="wardenMode" ${build && p.wardensLeft && (p.freeKnight || knightCount(v, me, 1) < 2) && hasRes(p.res, cK) && legalWardenSpots(v, me).length ? '' : 'disabled'}>+ ${p.freeKnight ? 'Place Free ' + KNIGHT_NAMES[p.freeKnight] : 'Recruit Knight ' + costHtml(cK)}</button></div>
    ${wRows || '<p class="muted">No knights yet. Recruit one on an empty corner next to your road.</p>'}
    <h3 style="margin-top:10px">City Improvements ${myTown ? '' : '<small class="muted">(needs a town)</small>'}</h3>
    ${tracks}
    <p style="margin:6px 0 2px"><b>Your commodities:</b> ${WARE_KEYS.map(k => `${WARES[k].icon} ${WARES[k].name} <b>${p.wares[k] || 0}</b>`).join(' · ')}</p>
    <h3 style="margin-top:10px">Town Walls</h3>
    <div class="row"><span class="grow muted">Each wall raises your hand limit on a 7 by 2 (yours is <b>${handLimit(v, me)}</b>). Up to ${WALL_MAX}.</span><button class="btn small green" data-act="wallMode" ${build && hasRes(p.res, costOf(v, me, 'wall')) && legalWalls(v, me).length ? '' : 'disabled'}>Build ${p.freeWall ? '(free)' : costHtml(COST.wall)}</button></div>
    <div class="row" style="margin-top:8px"><span class="grow"></span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
}
function tkCards(v) {
  const p = v.players[S.me], me = S.me, md = S.ui.md;
  const mine = v.current === me;
  const sub = md.pp;
  if (sub) {
    const C = PROG[sub];
    const need = C.need;
    let body = '', ok = true, args = {};
    if (need === 'res' || need === 'any' || need === 'ware') {
      const keys = need === 'res' ? RES : need === 'ware' ? WARE_KEYS : [...RES, ...WARE_KEYS];
      body = `<div class="pickgrid">${keys.map(k => `<button class="pick ${md.k === k ? 'on' : ''}" ${RES.includes(k) ? `style="--rc:${RES_INFO[k].color}"` : ''} data-act="ppPick" data-k="${k}"><span class="ic">${RES.includes(k) ? resIcon(k, 20) : WARES[k].icon}</span>${RES.includes(k) ? RES_INFO[k].name : WARES[k].name}</button>`).join('')}</div>`;
      ok = !!md.k; args = { res: md.k };
    } else if (need === 'richer' || need === 'kplayer' || need === 'cplayer') {
      const t = progTargets(v, me, sub) || [];
      body = t.length ? `<div class="row" style="flex-wrap:wrap">${t.map(o => `<button class="btn ${md.t === o ? 'gold' : 'alt'}" data-act="ppTarget" data-t="${o}" style="border-left:6px solid ${v.players[o].color}">${esc(v.players[o].name)}</button>`).join('')}</div>` : '<p class="muted">Nobody to target right now.</p>';
      ok = md.t !== undefined && md.t !== null; args = { target: md.t };
    } else if (need === 'dice') {
      const d = md.dice || (md.dice = [3, 4]);
      body = `<div class="row" style="justify-content:center;gap:18px">${[0, 1].map(i => `<div style="text-align:center"><div class="muted">${i ? 'Red' : 'White'}</div><div class="row" style="gap:4px"><button class="btn small alt" data-act="ppDie" data-i="${i}" data-d="-1">−</button>${dieHtml(d[i], i === 1)}<button class="btn small alt" data-act="ppDie" data-i="${i}" data-d="1">+</button></div></div>`).join('')}</div><p class="muted" style="text-align:center">Total ${d[0] + d[1]}</p>`;
      args = { dice: d };
    }
    return `<h3>${C.name}</h3><p>${C.desc}</p>${body}
      <div class="row" style="margin-top:10px"><button class="btn green" data-act="ppGo" ${ok ? '' : 'disabled'} data-args='${esc(JSON.stringify(args))}'>Play</button><button class="btn alt small" data-act="ppBack">Back</button></div>`;
  }
  const list = p.prog.map(c => {
    const C = PROG[c.type];
    const can = mine && (C.preRoll ? v.phase === 'roll' : v.phase === 'main');
    return `<div class="dev"><div class="art pc" style="--tc:${TK[C.track].color}">${WARES[TK[C.track].ware].icon}</div><div class="d"><b>${C.name}</b> <small style="color:${TK[C.track].color}">${TK[C.track].name}</small><br>${C.desc}</div>
      <button class="btn small" data-act="ppOpen" data-c="${c.type}" ${can ? '' : 'disabled'}>Play</button></div>`;
  }).join('');
  const left = v.progLeft ? Object.entries(TK).map(([k, T]) => `<span style="color:${T.color}">${T.name} ${v.progLeft[k]}</span>`).join(' · ') : '';
  return `<h3>📜 Progress Cards <small class="muted">(${p.prog.length}/${PROG_LIMIT})</small></h3>
    ${p.trim ? `<p class="warn">You have more than ${PROG_LIMIT}. Discard one:</p><div class="row" style="flex-wrap:wrap">${p.prog.map(c => `<button class="btn small alt" data-act="trimGo" data-c="${c.type}">${PROG[c.type].name}</button>`).join('')}</div>` : ''}
    ${list || '<p class="muted">No progress cards yet. When the event die shows a gate, players whose improvement in that color is high enough draw one.</p>'}
    ${p.vpCards ? `<p>Point cards revealed: <b>${p.vpCards}</b></p>` : ''}
    <div class="row" style="margin-top:8px"><span class="muted grow">Left: ${left}</span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
}
const MODALS = {
  peek(v) {
    const pk = v.pick, q = v.players[pk.target], md = S.ui.md;
    if (md.peekId !== pk.target + ':' + pk.card) { md.peekId = pk.target + ':' + pk.card; md.take = []; }
    const take = md.take;
    const head = `<h3>${PROG[pk.card].name}: ${esc(q.name)}'s ${pk.card === 'snoop' ? 'Progress Cards' : 'Hand'}</h3><p class="muted">Tap ${pk.n === 1 ? 'the card' : pk.n + ' cards'} you want to take.</p>`;
    let cards = '';
    if (pk.card === 'snoop') cards = (q.prog || []).map((c, i) => `<button class="btn small ${take.includes(i) ? 'gold' : 'alt'}" data-act="peekTake" data-i="${i}">${PROG[c.type].name}</button>`).join('');
    else {
      const list = [];
      for (const k of RES) for (let i = 0; i < (q.res ? q.res[k] : 0); i++) list.push(k);
      for (const k of WARE_KEYS) for (let i = 0; i < (q.wares ? q.wares[k] || 0 : 0); i++) list.push(k);
      md.list = list;
      cards = list.map((k, i) => `<button class="pkc ${take.includes(i) ? 'on' : ''}" data-act="peekTake" data-i="${i}" style="--rc:${RES.includes(k) ? RES_INFO[k].color : TK[WARES[k].hall].color}">${RES.includes(k) ? resIcon(k, 26) : `<span class="wic">${WARES[k].icon}</span>`}<small>${RES.includes(k) ? RES_INFO[k].name : WARES[k].name}</small></button>`).join('');
    }
    return `${head}<div class="pkrow">${cards || '<i>No cards.</i>'}</div>
      <div class="row" style="margin-top:10px"><span class="grow">${take.length} / ${pk.n}</span><button class="btn green" data-act="peekGo" ${take.length === pk.n ? '' : 'disabled'}>Take</button></div>`;
  },
  over(v) {
    const ranked = v.players.slice().sort((a, b) => (b.vpTotal ?? b.vp) - (a.vpTotal ?? a.vp));
    const hist = Object.entries(v.rollHist || {}).sort((a, b) => a[0] - b[0]).map(([k, c]) => `${k}:${c}`).join(' · ');
    return `<h2>🏆 ${esc(v.players[v.winner].name)} Wins!</h2>
      ${ranked.map((q, i) => `<div class="seat"><span class="sw" style="background:${q.color}"></span><div class="nm">${i + 1}. ${esc(q.name)}</div><b>${q.vpTotal ?? q.vp} pts</b><span class="muted">${(q.dev || []).filter(d => d.type === 'landmark').length ? '🏛️×' + q.dev.filter(d => d.type === 'landmark').length : ''}</span></div>`).join('')}
      <p class="muted">Rolls: ${hist}</p>
      <div class="row">${S.role !== 'client' ? `<button class="btn green" data-act="rematch">Play Again</button>` : ''}<button class="btn alt" data-act="leave">Main Menu</button><button class="btn alt small" data-act="closeModal">View Board</button></div>`;
  },
  discard(v) {
    const need = v.discard[S.me], p = v.players[S.me];
    const sel = S.ui.md.discard || (S.ui.md.discard = { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0, yarn: 0, parchment: 0, steel: 0 });
    const wk = isTK(v) ? WARE_KEYS : [];
    const tot = sumRes(sel) + wk.reduce((a, k) => a + (sel[k] || 0), 0);
    return `<h3>The bandit strikes! Discard ${need} card${need > 1 ? 's' : ''}</h3>
      <div class="stepgrid">${RES.map(k => stepper(k, sel[k], p.res[k], 'discStep', `<div class="have">have ${p.res[k]}</div>`)).join('')}${wk.map(k => wstepper(k, sel[k] || 0, p.wares[k] || 0)).join('')}</div>
      <div class="row" style="margin-top:10px"><span class="grow">${tot} / ${need} selected</span><button class="btn" data-act="discardGo" ${tot === need ? '' : 'disabled'}>Discard</button></div>`;
  },
  steal(v) {
    return `<h3>Steal from Whom?</h3><div class="row">${S.ui.md.targets.map(t => `<button class="btn" style="background:${v.players[t].color};color:${v.players[t].color === '#f1ede2' ? '#222' : '#fff'}" data-act="stealGo" data-t="${t}">${esc(v.players[t].name)} (${v.players[t].resCount} 🂠)</button>`).join('')}</div>
      <div class="row" style="margin-top:8px"><button class="btn alt small" data-act="closeModal">Back</button></div>`;
  },
  incoming(v) {
    const o = v.offer, p = v.players[S.me];
    const c = S.ui.counter && S.ui.counter.id === o.id ? S.ui.counter : null;
    const openGive = !sumAll(v, o.give), openGet = !sumAll(v, o.get);
    const who = esc(v.players[o.from].name);
    if (c) {
      // build a response: c.give = what they give me, c.get = what I give them
      return `<h3>${openGive ? `${who} wants ${resList(o.get)}. What do you want for it?` : openGet ? `${who} offers ${resList(o.give)}. What will you give?` : `Counter ${who}'s offer`}</h3>
        <div class="muted">You get</div><div class="stepgrid">${RES.map(k => stepper(k, c.give[k] || 0, 9, 'cGive')).join('')}</div>
        <div class="muted" style="margin-top:6px">You give</div><div class="stepgrid">${RES.map(k => stepper(k, c.get[k] || 0, p.res[k], 'cGet', `<div class="have">have ${p.res[k]}</div>`)).join('')}</div>
        <div class="row" style="margin-top:10px"><button class="btn green" data-act="counterGo" ${sumRes(c.give) && sumRes(c.get) && hasRes(p.res, c.get) ? '' : 'disabled'}>Send</button><button class="btn alt small" data-act="counterBack">Back</button><span class="grow"></span><button class="btn small" data-act="respond" data-a="0">Decline</button></div>`;
    }
    const canPay = !openGet && hasAll(v, p, o.get);
    return `<h3>${who} Wants to Trade</h3>
      <div class="offerline">You get: ${openGive ? '<i>you name it</i>' : resList(o.give)}</div>
      <div class="offerline">You give: ${openGet ? '<i>you name it</i>' : resList(o.get)}</div>
      <div class="row">${openGive || openGet ? `<button class="btn green" data-act="counterOpen">Make an Offer</button>` : `<button class="btn green" data-act="respond" data-a="1" ${canPay ? '' : 'disabled'}>Accept</button><button class="btn alt" data-act="counterOpen">Counter</button>`}<button class="btn" data-act="respond" data-a="0">Decline</button>${!openGet && !canPay ? '<span class="muted">You don\'t have the cards.</span>' : ''}</div>`;
  },
  viewOffer(v) {
    const o = v.offer;
    return `<h3>${esc(v.players[o.from].name)}'s Offer</h3><div class="offerline">Gives: ${sumAll(v, o.give) ? resList(o.give) : '<i>open</i>'}</div><div class="offerline">Wants: ${sumAll(v, o.get) ? resList(o.get) : '<i>open</i>'}</div>
      ${Object.entries(o.responses).map(([pid, r]) => `<div>${pname(+pid)}: ${r.a === 'yes' ? '✅ ' + (r.counter ? 'counter-offer' : 'accepted') : '❌ declined'}</div>`).join('')}
      <button class="btn alt small" data-act="closeModal">Close</button>`;
  },
  myOffer(v) {
    const o = v.offer;
    const p = v.players[S.me];
    const others = v.players.filter(q => q.id !== S.me && (!o.to || o.to.includes(q.id)));
    return `<h3>Your Offer</h3><div class="offerline">You give: ${sumAll(v, o.give) ? resList(o.give) : '<i>open</i>'} · You get: ${sumAll(v, o.get) ? resList(o.get) : '<i>open</i>'}</div>
      ${others.map(q => { const r = o.responses[q.id]; return `<div class="resp"><span class="sw" style="display:inline-block;width:16px;height:16px;border-radius:50%;background:${q.color}"></span><span class="grow">${esc(q.name)}${r && r.a === 'yes' && r.counter ? `: you give ${resList(r.give)} for ${resList(r.get)}` : ''}</span>${r && r.a === 'yes' ? `<button class="btn green small" data-act="confirmTrade" data-w="${q.id}" ${hasAll(v, p, r.give) ? '' : 'disabled'}>${r.counter ? 'Accept' : 'Trade'}</button>` : r ? '<span>❌</span>' : '<span class="muted">thinking…</span>'}</div>`; }).join('')}
      <div class="row" style="margin-top:8px"><button class="btn alt" data-act="cancelOffer">Cancel Offer</button><span class="grow"></span><button class="btn alt small" data-act="closeModal">Hide</button></div>`;
  },
  trade(v) {
    const p = v.players[S.me];
    const md = S.ui.md;
    md.tab = md.tab || 'players';
    md.give = md.give || {}; md.get = md.get || {};
    const tabs = `<div class="tptabs"><button class="${md.tab === 'players' ? 'on' : ''}" data-act="tradeTab" data-t="players">Player Trade</button><button class="${md.tab === 'bank' ? 'on' : ''}" data-act="tradeTab" data-t="bank">Bank Trade</button></div>`;
    const card = (k, n, act, dim, extra = '') => !RES.includes(k) ? `<button class="rcard wcard ${dim ? 'dim' : ''}" style="--rc:${TK[WARES[k].hall].color}" data-act="${act}" data-k="${k}" ${dim ? 'disabled' : ''} aria-label="${WARES[k].name}"><span class="rn">${n}</span><span class="ri">${WARES[k].icon}</span><span class="rl">${WARES[k].name}</span>${extra}</button>` : `<button class="rcard ${dim ? 'dim' : ''}" style="--rc:${RES_INFO[k].color};--bg:url(${hasArt(TILE_OF[k]) ? new URL(artUrl(TILE_OF[k]), location.href).href : ''})" data-act="${act}" data-k="${k}" ${dim ? 'disabled' : ''} aria-label="${RES_INFO[k].name}"><span class="rn">${n}</span><span class="ri">${resIcon(k, 34)}</span><span class="rl">${RES_INFO[k].name}</span>${extra}</button>`;
    const slot = (k, n, act) => `<button class="rslot ${n ? 'on' : ''}" data-act="${act}" data-k="${k}" ${n ? '' : 'tabindex="-1"'}>${n ? n + (act ? ' <i>✕</i>' : '') : ''}</button>`;
    let rows, ok, okAct, title, hint;
    if (md.tab === 'bank') {
      const ratios = harborRatios(v, S.me);
      const BK = isTK(v) ? [...RES, ...WARE_KEYS] : RES;
      for (const k of BK) if (!RES.includes(k)) ratios[k] = bankRatio(v, S.me, k);
      const hv = k => RES.includes(k) ? p.res[k] : (p.wares[k] || 0), bk = k => RES.includes(k) ? v.bank[k] : '∞';
      hint = 'Tap a card you have enough of to give, then tap the card you want.';
      rows = `<div class="tprow"><span class="tplab">Give</span>${BK.map(k => `<div class="tpcol">${card(k, hv(k), 'bgive', hv(k) < ratios[k], `<span class="rr">${ratios[k]}:1</span>`)}${slot(k, md.bgive === k ? ratios[k] : 0, '')}</div>`).join('')}</div>
        <div class="tprow"><span class="tplab">Get</span>${BK.map(k => `<div class="tpcol">${slot(k, md.bget === k ? 1 : 0, '')}${card(k, bk(k), 'bget', md.bgive === k || (RES.includes(k) && v.bank[k] < 1))}</div>`).join('')}</div>`;
      ok = md.bgive && md.bget && md.bgive !== md.bget && hv(md.bgive) >= ratios[md.bgive]; okAct = 'bankGo';
    } else {
      const PK = isTK(v) ? [...RES, ...WARE_KEYS] : RES, hv2 = k => RES.includes(k) ? p.res[k] : (p.wares[k] || 0);
      const g = sumAll(v, md.give), w = sumAll(v, md.get);
      hint = g && w ? 'Offer goes to everyone. The first to accept trades with you.' : w ? 'Leave Give empty and they will name a price.' : g ? 'Leave Get empty and they will say what they would give.' : 'Top row: tap your cards to give. Bottom row: tap the cards you want.';
      rows = `<div class="tprow"><span class="tplab">Give</span>${PK.map(k => `<div class="tpcol">${card(k, hv2(k), 'tgAdd', !hv2(k) || (md.give[k] || 0) >= hv2(k))}${slot(k, md.give[k] || 0, 'tgSub')}</div>`).join('')}</div>
        <div class="tprow"><span class="tplab">Get</span>${PK.map(k => `<div class="tpcol">${slot(k, md.get[k] || 0, 'tkSub')}${card(k, md.get[k] || 0, 'tkAdd', (md.get[k] || 0) >= 9)}</div>`).join('')}</div>`;
      ok = g || w; okAct = 'offerGo';
    }
    return `<div class="tpanel"><div class="tpmain">${tabs}<div class="tphint">${hint}</div>${rows}</div>
      <div class="tprail"><button class="trb" data-act="closeModal" aria-label="Hide" title="Hide">${ICO_HIDE}</button><button class="trb x" data-act="tradeClear" aria-label="Clear" title="Clear">✕</button><button class="trb ok" data-act="${okAct}" ${ok ? '' : 'disabled'} aria-label="Confirm" title="${md.tab === 'bank' ? 'Trade' : 'Offer'}">✓</button></div></div>`;
  },
  gold(v) {
    const n = Math.min(v.goldPick[S.me], RES.reduce((s, k) => s + v.bank[k], 0));
    const sel = S.ui.md.gold || (S.ui.md.gold = { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 });
    const tot = sumRes(sel);
    const tre = (v.log.slice(-4).some(e => e.t && e.t.includes('sunken treasure')));
    const aq = v.goldWhy && v.goldWhy[S.me] === 'aqueduct';
    return `<h3>${tre && hasArt('treasure_chest') ? AIMG('treasure_chest', 'h3img') : aq ? '⛲' : '💰'} ${tre ? 'Sunken Treasure' : aq ? 'Waterworks' : 'Gold Vein'}! Pick ${n} resource${n > 1 ? 's' : ''}</h3>
      <div class="stepgrid">${RES.map(k => stepper(k, sel[k], Math.min(v.bank[k], sel[k] + n - tot), 'goldStep')).join('')}</div>
      <div class="row" style="margin-top:10px"><span class="grow">${tot} / ${n}</span><button class="btn green" data-act="goldGo" ${tot === n ? '' : 'disabled'}>Take</button></div>`;
  },
  log(v) {
    return `<h3>Game Log</h3><div class="logfull">${v.log.filter(e => !e.quiet).slice().reverse().map(e => `<div class="${e.kind || ''}">${logText(e.t)}</div>`).join('')}</div><button class="btn alt small" data-act="closeModal">Close</button>`;
  },
  cards(v) {
    if (isTK(v)) return tkCards(v);
    const p = v.players[S.me];
    const mine = v.current === S.me;
    const icon = { militia: '⚔️', landmark: '🏛️', roadwork: '🛤️', windfall: '🎁', monopoly: '💰' };
    const sub = S.ui.md.pick;
    if (sub) {
      const sel = S.ui.md.sel || [];
      const need = sub === 'windfall' ? 2 : 1;
      return `<h3>${DEV_INFO[sub].name}: pick ${need === 2 ? 'two resources' : 'a resource'}</h3>
        <div class="pickgrid">${RES.map(k => `<button class="pick ${sel.includes(k) ? 'on' : ''}" style="--rc:${RES_INFO[k].color}" data-act="cardPick" data-k="${k}"><span class="ic">${resIcon(k, 20)}</span>${RES_INFO[k].name}${sel.filter(x => x === k).length > 1 ? ' ×2' : ''}</button>`).join('')}</div>
        <div class="row" style="margin-top:10px"><button class="btn green" data-act="cardGo" ${sel.length === need ? '' : 'disabled'}>Play</button><button class="btn alt small" data-act="cardBack">Back</button></div>`;
    }
    const groups = {};
    p.dev.forEach(d => { groups[d.type] = groups[d.type] || { n: 0, ready: 0 }; groups[d.type].n++; if (d.turn < v.turn) groups[d.type].ready++; });
    const canPlayPhase = mine && !v.devPlayed && (v.phase === 'main' || v.phase === 'roll');
    const list = Object.entries(groups).map(([t, g]) => {
      const okPhase = canPlayPhase && t !== 'landmark' && (t === 'militia' || v.phase === 'main') && g.ready > 0;
      const fn = 'fortune_' + (t === 'monopoly' ? 'market' : t);
      return `<div class="dev"><div class="art ${hasArt(fn) ? 'img' : ''}">${hasArt(fn) ? AIMG(fn, 'cardimg') : icon[t]}</div><div class="d"><b>${DEV_INFO[t].name} ×${g.n}</b>${DEV_INFO[t].desc}${g.ready < g.n && t !== 'landmark' ? ' <i>(new cards can be played next turn)</i>' : ''}</div>
        ${t !== 'landmark' ? `<button class="btn small" data-act="playCard" data-c="${t}" ${okPhase ? '' : 'disabled'}>Play</button>` : ''}</div>`;
    }).join('');
    return `<h3>Deck</h3>${list || `<p class="muted">No fortune cards yet. Buy one for ${costHtml(costOf(v, S.me, 'card'))}.</p>`}
      ${v.devPlayed && mine ? '<p class="muted">You already played a card this turn.</p>' : ''}
      ${v.options.isles ? (() => { const hb = Object.keys(v.buildings).some(x => v.buildings[x].owner === S.me && v.board.vertices[x].harbor); const st = LIGHT_STAGES[p.light]; return `<div class="dev"><div class="art ${hasArt('lighthouse_1') ? 'img' : ''}">${hasArt('lighthouse_1') ? AIMG('lighthouse_' + Math.max(1, p.light), 'lhimg') : '🗼'}</div><div class="d"><b>Lighthouse · Stage ${p.light}/4</b>${p.light >= 4 ? 'Lit! It is worth +2 points.' : `Your own wonder. Build it one stage at a time; each stage has its own cost, shown on the button. Once all 4 stages are done the lighthouse is lit for +2 points, and the first one lit in the game earns +1 more${v.lightFirst !== null ? ` (${esc(v.players[v.lightFirst].name)} was first)` : ''}.`}${hb ? '' : ' <i>You need a village or town on a harbor to start.</i>'}</div>${p.light < 4 ? `<button class="btn small" data-act="buildLight" ${canBuildNow(v) && hb && hasRes(p.res, st) ? '' : 'disabled'}>Build ${costHtml(st)}</button>` : ''}</div>
        <div class="dev"><div class="art">${hasArt('res_cloth') ? AIMG('res_cloth', 'mimg') : '🧵'}</div><div class="d"><b>Cloth: ${p.cloth}</b>Every 2 cloth is a point (${clothVP(p)} now). Weaver hamlets trade cloth on their number with anyone who has a building on or beside the hamlet, or a ship touching it.</div></div>`; })() : ''}
      ${v.options.fleets ? `<div class="dev"><div class="art">💨</div><div class="d"><b>Swift Sails</b>${p.swift ? 'Fitted: you can set sail twice each turn.' : 'Permanent upgrade: set sail twice each turn.'}</div>${p.swift ? '' : `<button class="btn small" data-act="buySwift" ${canBuildNow(v) && hasRes(p.res, COST.swift) ? '' : 'disabled'}>Fit ${costHtml(COST.swift)}</button>`}</div>` : ''}
      <div class="row" style="margin-top:8px"><span class="muted grow">${v.deckCount} left in the deck</span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
  },
  playerInfo(v) {
    const q = v.players[S.ui.md.p], mine = q.id === S.me;
    const rows = [];
    const add = (ic, label, val) => rows.push(`<div class="irow"><span class="ii">${ic}</span><span class="grow">${label}</span><b>${val}</b></div>`);
    const blds = Object.values(v.buildings).filter(b => b.owner === q.id);
    add('🏠', 'Villages (1 pt each)', blds.filter(b => b.type === 'village').length);
    add('🏘️', 'Towns (2 pts each)', blds.filter(b => b.type === 'town').length);
    add('🂠', 'Resource cards in hand', q.resCount);
    if (!isTK(v)) { add('📜', 'Fortune cards (hidden)', q.devCount); add('⚔️', 'Militia played', q.knights); }
    add('🛣️', 'Longest road length', q.longest || 0);
    add('📦', 'Pieces left (roads · villages · towns' + (v.options.voyages ? ' · ships' : '') + (isTK(v) ? ' · knights' : '') + ')', [q.roadsLeft, q.villagesLeft, q.townsLeft, ...(v.options.voyages ? [q.shipsLeft] : []), ...(isTK(v) ? [q.wardensLeft] : [])].join(' · '));
    if (v.longestRoad === q.id) add('🏅', 'Longest Highway', '+2 pts');
    if (v.largestArmy === q.id) add('🏅', 'Largest Militia', '+2 pts');
    if (q.charters && q.charters.length) add('🏴', 'New isles settled', `+${q.charters.length} pts`);
    if (v.options.wardens) { add('⚔️', 'Active knight strength', defenseOf(v, q.id)); if (q.shields) add('🛡️', 'Defender of the Realm', `+${q.shields} pts`); add('🏛️', 'Improvements (Trade · Politics · Science)', `${q.halls.market} · ${q.halls.guard} · ${q.halls.scholar}`); for (const k in v.metro || {}) if (v.metro[k] && v.metro[k].pid === q.id) add('🏙️', `${TK[k].name} Metropolis`, '+2 pts'); if (v.merchant && v.merchant.pid === q.id) add('🧑‍💼', 'The Trader', '+1 pt'); if (q.vpCards) add('📜', 'Point cards', `+${q.vpCards} pts`); add('📜', 'Progress cards', q.progCount || 0); if (q.wares) add('🧵', 'Cloth · Paper · Coin', `${q.wares.yarn} · ${q.wares.parchment} · ${q.wares.steel}`); const pal = Object.values(v.buildings).filter(b => b.owner === q.id && b.wall).length; if (pal) add('🏰', 'Town walls (hand limit ' + (7 + 2 * pal) + ')', pal); }
    if (v.options.caravans) { add('🪙', 'Coins', q.coins); if (v.purse === q.id) add('👛', 'Golden Purse', '+1 pt'); if (v.caravanMaster === q.id) add('🐪', 'Caravan Master', '+1 pt'); }
    if (v.options.fleets) { if (q.rescues) add('🛟', 'Crews rescued', `+${q.rescues} pts`); if (v.cartographer === q.id) add('🧭', 'Cartographer', '+2 pts'); if (q.swift) add('💨', 'Swift Sails', 'Fitted'); }
    if (v.options.isles) { add('🧵', 'Cloth (2 = 1 pt)', q.cloth); add('🗼', 'Lighthouse stages', `${q.light}/4`); }
    return `<h3 style="display:flex;align-items:center;gap:8px">${portrait(q.name, q.color, q.kind === 'bot', 34)} ${esc(q.name)}${q.kind === 'bot' ? ` <small class="muted">Computer · ${q.difficulty[0].toUpperCase() + q.difficulty.slice(1)}</small>` : ''}</h3>
      <p style="margin:0 0 6px"><b style="font-size:20px">${mine ? q.vpTotal : q.vp}</b> points${mine ? '' : ' showing'} · Goal: ${v.options.vpToWin}</p>
      <div class="ilist">${rows.join('')}</div>
      <div class="row" style="margin-top:8px"><span class="grow"></span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
  },
  bazaar(v) {
    const p = v.players[S.me], build = canBuildNow(v);
    const ts = caravanTargets(v);
    const holder = id => id === null || id === undefined ? 'nobody yet' : esc(v.players[id].name);
    return `<h3>🐪 Rivers &amp; Caravans</h3>
      <p class="muted" style="margin:0 0 6px">You have <b>${p.coins} coin${p.coins === 1 ? '' : 's'}</b>. Earn them by bridging the river (bridges cost ${costHtml(COST_BRIDGE)}), building beside it, and sending caravans. Golden Purse (+1 point): most coins, at least 4, now ${holder(v.purse)}. Caravan Master (+1 point): most caravans sent, at least 3, now ${holder(v.caravanMaster)}.</p>
      <b>Buy from the Bazaar</b> <span class="muted">(${COIN_PRICE} coins each, ${Math.max(0, 2 - (v.coinBuys || 0))} left this turn)</span>
      <div class="pickgrid" style="margin:6px 0 10px">${RES.map(k => `<button class="pick" style="--rc:${RES_INFO[k].color}" data-act="coinBuy" data-k="${k}" ${build && p.coins >= COIN_PRICE && (v.coinBuys || 0) < 2 && v.bank[k] > 0 ? '' : 'disabled'}><span class="ic">${resIcon(k, 20)}</span>${RES_INFO[k].name}</button>`).join('')}</div>
      <div class="row"><span class="grow"><b>Send a Caravan</b> <span class="muted">${costHtml(COST.caravan)} · extends the line from the oasis (${v.camels.length}/${CARAVAN_MAX}). You earn 1 coin, and every other player with a building where it stops earns 1 too.</span></span>
      <button class="btn small green" data-act="caravanMode" ${build && hasRes(p.res, COST.caravan) && ts.length ? '' : 'disabled'}>Send Caravan</button></div>
      <div class="row" style="margin-top:8px"><span class="grow"></span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
  },
  realm(v) {
    if (isTK(v)) return tkRealm(v);
    const p = v.players[S.me], me = S.me;
    const build = canBuildNow(v), mainMine = v.phase === 'main' && v.current === me;
    const str = raidStrength(v), tot = v.players.reduce((a, q) => a + defenseOf(v, q.id), 0);
    const ws = myWardens(v, me).sort((a, b) => (a.v === S.ui.md.sel ? -1 : 0) - (b.v === S.ui.md.sel ? -1 : 0));
    const chase = new Set(chaseTargets(v, me));
    const maxR = wardenMaxRank(v, me);
    const cP = costOf(v, me, 'promote');
    const wRows = ws.map(w => `<div class="dev ${w.v === S.ui.md.sel ? 'sel' : ''}"><div class="art"><svg width="38" height="38" viewBox="-22 -26 44 46">${wardenShape(p.color, w.rank, w.active)}</svg></div>
      <div class="d"><b>Warden · Rank ${w.rank}</b>${w.active ? '🔥 Rallied (counts against raiders)' : 'Resting (rally to count)'}</div>
      <div class="row" style="gap:4px;flex-wrap:nowrap">
        ${!w.active ? `<button class="btn small" data-act="wAct" data-w="rally" data-at="${w.v}" ${build && hasRes(p.res, COST.rally) ? '' : 'disabled'}>Rally ${costHtml(COST.rally)}</button>` : ''}
        ${w.rank < 3 ? `<button class="btn small alt" data-act="wAct" data-w="promote" data-at="${w.v}" ${build && w.rank < maxR && w.promoted !== v.turn && hasRes(p.res, cP) ? '' : 'disabled'}>Promote ${costHtml(cP)}</button>` : ''}
        ${chase.has(w.v) ? `<button class="btn small gold" data-act="wChase" data-at="${w.v}" ${mainMine ? '' : 'disabled'}>Chase Bandit</button>` : ''}
      </div></div>`).join('');
    const myTown = Object.values(v.buildings).some(b => b.owner === me && b.type === 'town');
    const hallRows = Object.entries(HALLS).map(([k, H]) => {
      const lvl = p.halls[k], holder = v.hallCharter[k];
      const pips = [1, 2, 3, 4].map(i => `<span class="hp ${i <= lvl ? 'on' : ''}">${i}</span>`).join('');
      const others = v.players.filter(q => q.id !== me && q.halls[k]).map(q => `<span style="color:${q.color}">${esc(q.name)} ${q.halls[k]}</span>`).join(' · ');
      const next = lvl < 4 ? H.perks[lvl] || 'Basic Hall' : 'Complete';
      return `<div class="dev"><div class="art">${hasArt('hall_' + k) ? AIMG('hall_' + k, 'mimg') : H.icon}</div><div class="d"><b>${H.name}</b> ${pips}${holder !== null ? ` <span class="muted">Charter: ${esc(v.players[holder].name)}</span>` : ''}<br>
        <span class="muted">Next: ${lvl < 4 ? (lvl === 0 ? 'Level 1 (step toward the perks)' : `Level ${lvl + 1}: ${next}`) : 'Complete'}</span>${others ? `<br><small>${others}</small>` : ''}</div>
        ${lvl < 4 ? `<button class="btn small" data-act="hallUp" data-h="${k}" ${build && myTown && (p.wares[HALL_WARE[k]] || 0) >= lvl + 1 ? '' : 'disabled'}>Raise ${WARES[HALL_WARE[k]].icon.repeat(lvl + 1)}</button>` : ''}</div>`;
    }).join('');
    return `<h3>🪖 Wardens &amp; Raiders</h3>
      <p class="muted" style="margin:0 0 6px">Raider fleet: <b>${v.raid.pos}/${RAID_LEN}</b> (moves on any roll showing a 1). They attack with <b>${str}</b> (one per town on the board) against <b>${tot}</b> rallied warden strength.
      Win: the strongest defender earns a Realm Shield (+1 point). Lose: town owners with the weakest defense lose half their cards and a Hall level. All wardens rest afterward.</p>
      <div class="row" style="margin-bottom:6px"><b class="grow">Your Wardens (${ws.length}/${ws.length + p.wardensLeft})</b><button class="btn small green" data-act="wardenMode" ${build && p.wardensLeft && hasRes(p.res, COST.warden) && legalWardenSpots(v, me).length ? '' : 'disabled'}>+ Station Warden ${costHtml(COST.warden)}</button></div>
      ${wRows || '<p class="muted">No wardens yet. Station one on an empty corner next to your road. Wardens block other players\' roads and can chase the bandit off a tile they touch.</p>'}
      <h3 style="margin-top:10px">Halls ${myTown ? '' : '<small class="muted">(needs a town)</small>'}</h3>
      ${hallRows}
      <p class="muted" style="margin:4px 0 0">Halls are raised with <b>wares</b>: a town on pasture makes ${WARES.yarn.icon} Yarn, on forest ${WARES.parchment.icon} Parchment, on mountains ${WARES.steel.icon} Steel (1 resource + 1 ware instead of 2 resources). Level n costs n wares. First to level 4 in a hall wins its Charter (+2 points).</p>
      <p style="margin:6px 0 2px"><b>Your wares:</b> ${Object.entries(WARES).map(([k, W]) => `${W.icon} ${W.name} <b>${p.wares[k] || 0}</b>`).join(' · ')}</p>
      <h3 style="margin-top:10px">Palisades <small class="muted">(walls around your towns)</small></h3>
      <div class="row"><span class="grow muted">Each palisade raises the hand limit when a 7 is rolled by 2 (yours is <b>${handLimit(v, me)}</b>). Up to ${WALL_MAX}.</span><button class="btn small green" data-act="wallMode" ${build && hasRes(p.res, COST.wall) && legalWalls(v, me).length ? '' : 'disabled'}>Build ${costHtml(COST.wall)}</button></div>
      <div class="row" style="margin-top:8px"><span class="grow"></span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
  },
  menu(v) {
    const code = S.role === 'host' ? H.lobby.code : S.role === 'client' ? C.code : null;
    return `<h3>Menu</h3>
      <p style="margin:0 0 6px"><b>${v.options.voyages ? '⛵ Seafolk' : '🏝️ Classic'}</b>${EXPANSIONS.filter(x => v.options[x.id]).map(x => ` · ${x.icon} ${x.name}`).join('')} · Goal: ${v.options.vpToWin} pts</p>
      ${code ? `<p>Game code: <b style="font-size:22px;letter-spacing:4px">${esc(code)}</b></p>` : ''}
      ${IOS ? '' : `<div class="row" style="margin-bottom:8px"><span class="grow">Full Screen <span class="muted">(hides the phone's status bar)</span></span><div class="seg"><button class="${S.settings.full ? 'on' : ''}" data-act="full" data-v="1">On</button><button class="${!S.settings.full ? 'on' : ''}" data-act="full" data-v="0">Off</button></div></div>`}
      ${IOS ? '' : `<div class="row" style="margin-bottom:8px"><span class="grow">Phone Buttons <span class="muted">(Back, Home, Recents in full screen)</span></span><div class="seg"><button class="${S.settings.navbar ? '' : 'on'}" data-act="navbar" data-v="0">Hide</button><button class="${S.settings.navbar ? 'on' : ''}" data-act="navbar" data-v="1">Show</button></div></div>`}
      <div class="row" style="margin-bottom:8px"><span class="grow">Sound</span><div class="seg"><button class="${S.settings.sound ? 'on' : ''}" data-act="sound" data-v="1">On</button><button class="${!S.settings.sound ? 'on' : ''}" data-act="sound" data-v="0">Off</button></div></div>
      <div class="row" style="margin-bottom:8px"><span class="grow">Follow Other Players' Moves</span><div class="seg"><button class="${S.settings.follow ? 'on' : ''}" data-act="setFollow" data-v="1">On</button><button class="${S.settings.follow ? '' : 'on'}" data-act="setFollow" data-v="0">Off</button></div></div>
      ${S.role !== 'client' ? `<div class="row" style="margin-bottom:8px"><span class="grow">Computer Speed</span><div class="seg"><button class="${S.settings.botSpeed === 'normal' ? 'on' : ''}" data-act="botSpeed" data-v="normal">Normal</button><button class="${S.settings.botSpeed === 'fast' ? 'on' : ''}" data-act="botSpeed" data-v="fast">Fast</button></div></div>` : ''}
      <div class="row" style="margin-bottom:8px"><span class="grow">Bank</span>${RES.map(k => `${resIcon(k, 20)}${v.bank[k]}`).join(' ')}</div>
      <div class="row">
        <button class="btn alt small" data-act="rules">How to Play</button>
        <button class="btn alt small" data-act="reload">Reload App</button>
        <button class="btn small" data-act="leaveConfirm">Leave Game</button>
        <span class="grow"></span><button class="btn green small" data-act="closeModal">Back to Game</button>
      </div>
      ${S.ui.md.confirmLeave ? `<p><b>${S.role === 'client' ? 'You can rejoin from the main menu.' : 'Your game is saved; you can resume it from the main menu.'}</b> <button class="btn tiny" data-act="leaveKeep">Leave</button></p>` : ''}`;
  },
  xinfo() {
    const f = XHELP[S.ui.md.x]; if (!f) return '';
    return `<div class="xhelp">${f()}</div><div class="row" style="margin-top:8px"><span class="grow"></span>${S.ui.md.back ? '<button class="btn alt small" data-act="xback">Back</button>' : ''}<button class="btn green small" data-act="${S.ui.md.back ? 'closeModal' : 'xback'}">Got It</button></div>`;
  },
  rules() {
    return `<h3>How to Play Hexstead</h3>
    <div style="font-size:13px;line-height:1.45">
    <p><b>Goal:</b> be the first to reach the target points (usually 10) on your turn.</p>
    <p><b>Setup:</b> everyone places a village and a road, then again in reverse order. Your second village gives you one of each neighboring resource.</p>
    <p><b>Your turn:</b> roll the dice. Every tile showing that number pays its resource to each touching village (1) or town (2). Then trade and build, and end your turn.</p>
    <p><b>Costs:</b> Road ${costHtml(COST.road)} · Village ${costHtml(COST.village)} (1 pt) · Town ${costHtml(COST.town)} (upgrade, 2 pts) · Fortune card ${costHtml(COST.card)}.</p>
    <p><b>Placing:</b> villages need a free corner with no building on any neighboring corner, and must touch your road. Roads extend your network.</p>
    <p><b>Rolling 7:</b> anyone holding more than 7 cards discards half. The roller moves the bandit to a tile (it stops producing) and takes a random card from a player touching it.</p>
    <p><b>Trading:</b> offer any swap to other players, or trade 4:1 with the bank. Villages on a harbor improve that: 3:1 for any, or 2:1 for the shown resource.</p>
    <p><b>Fortune cards:</b> Militia (move the bandit), Roadwork (2 free roads), Windfall (take 2 resources), Market Corner (take everyone's cards of one type), Landmark (+1 hidden point). One card per turn, not on the turn you buy it.</p>
    <p><b>Bonuses (2 pts each):</b> Longest Highway (5+ continuous roads) and Largest Militia (3+ Militia played).</p>
    <p><b>5–6 players:</b> the Great Isle map, a bigger bank and deck, and an extra build phase after each turn.</p>
    <p><b>⛵ Seafolk:</b> Ships ${costHtml(COST.ship)} sail along water edges from your village or another ship (roads and ships only connect at your own buildings). Settling a new outer isle earns an Explorer's Charter (+2 points). In setup you may launch a ship instead of a road. Building next to the Mist reveals what's there, and land discoveries give you a free card. Gold Veins pay any resource you choose. On a 7 you may move the bandit or the Sea Raider; the raider blocks new ships beside it and robs ship owners. Longest Highway counts roads and ships together.</p>
    <p><b>The bandit:</b> see <button class="btn tiny alt" data-act="xinfo" data-x="bandit">The Bandit</button></p>
    <p><b>Expansions:</b> each one adds new pieces and ways to score. Tap one to see how it works.</p>
    <div class="row wrap">${EXPANSIONS.map(x => `<button class="btn tiny alt" data-act="xinfo" data-x="${x.id}">${x.icon} ${x.name}</button>`).join('')}</div>
    </div><button class="btn green small" data-act="closeModal">Got It</button>`;
  },
};

// ---------------- events ----------------
const ACT = {
  home: () => { S.screen = 'home'; render(); },
  solo: () => { saveName(); hostOpen('solo'); },
  host: () => { saveName(); hostOpen('host'); },
  joinScreen: () => { saveName(); S.screen = 'join'; render(); },
  join: () => { saveName(); clientJoin(document.getElementById('code').value); },
  resume: () => { const sv = LS.get('host'); hostOpen(sv.role, true); },
  rejoin: () => { saveName(); clientJoin(LS.get('session').code, true); },
  rules: () => { S.ui.modal = 'rules'; renderModal(); },
  xinfo: el => { const back = S.ui.modal === 'rules' ? 'rules' : null; S.ui.modal = 'xinfo'; S.ui.md = { x: el.dataset.x, back }; renderModal(); },
  xback: () => { S.ui.modal = S.ui.md.back || null; S.ui.md = {}; renderModal(); },
  leave: () => leaveGame(false),
  leaveConfirm: () => { S.ui.md.confirmLeave = true; renderModal(); },
  leaveKeep: () => leaveGame(true),
  reload: () => location.reload(),
  share: async () => {
    const url = location.origin + location.pathname + '?join=' + H.lobby.code;
    try { if (navigator.share) await navigator.share({ title: 'Hexstead', text: `Join my Hexstead game: code ${H.lobby.code}`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch (e) {}
  },
  addBot: () => { addBot('medium'); hostBroadcast(); saveSession(); render(); },
  removeSeat: el => { const i = +el.dataset.i; const s = H.lobby.seats[i]; if (s.type === 'remote') { for (const [c, cid] of H.conns) if (cid === s.clientId) { H.net.send(c, { t: 'error', msg: 'The host removed you.', fatal: true }); } } H.lobby.seats.splice(i, 1); hostBroadcast(); render(); },
  botDiff: el => { H.lobby.seats[+el.dataset.i].difficulty = el.dataset.d; hostBroadcast(); render(); },
  vp: el => { H.lobby.opts.vpToWin = +el.dataset.v; hostBroadcast(); render(); },
  cycleColor: el => {
    const i = +el.dataset.i;
    if (S.role === 'client') return;
    const seats = H.lobby.seats, used = new Set(seats.map(s => s.color));
    const idx = COLORS.findIndex(c => c.id === seats[i].color);
    for (let k = 1; k <= COLORS.length; k++) { const c = COLORS[(idx + k) % COLORS.length]; if (!used.has(c.id)) { seats[i].color = c.id; break; } }
    if (i === 0) LS.set('color', seats[0].color);
    hostBroadcast(); render();
  },
  myColor: el => { LS.set('color', el.dataset.c); C.net && C.net.send({ t: 'lobbySet', color: el.dataset.c }); },
  start: () => hostStartGame(),
  rematch: () => { H.lobby.started = false; H.state = null; S.view = null; S.ui.modal = null; S.ui.overHidden = false; hostStartGame(); },
  // game
  roll: () => send({ type: 'roll' }),
  endTurn: () => { S.ui.mode = null; send({ type: 'endTurn' }); },
  endRoadwork: () => send({ type: 'endRoadwork' }),
  mode: el => { const m = el.dataset.m; S.ui.mode = S.ui.mode === m ? null : m; S.ui.buildOpen = false; render(); },
  buildMenu: () => { S.ui.buildOpen = !S.ui.buildOpen; sfx('tap'); renderGame(); },
  cancelMode: () => { S.ui.mode = null; S.ui.pending = null; S.ui.sailFrom = null; S.ui.buildOpen = false; renderGame(); },
  buyCard: () => { S.ui.buildOpen = false; send({ type: 'build', what: 'card' }); },
  openTrade: () => { S.ui.buildOpen = false; S.ui.modal = 'trade'; S.ui.md = { tab: 'players' }; renderModal(); },
  openCards: () => { S.ui.buildOpen = false; S.ui.modal = 'cards'; S.ui.md = {}; renderModal(); },
  buildLight: () => send({ type: 'build', what: 'light' }),
  buySwift: () => send({ type: 'build', what: 'swift' }),
  logToggle: () => { localStorage.setItem('hx_logOpen', localStorage.getItem('hx_logOpen') === '1' ? '0' : '1'); renderGame(); },
  playerInfo: el => { S.ui.modal = 'playerInfo'; S.ui.md = { p: +el.dataset.p }; renderModal(); },
  openBazaar: () => { S.ui.modal = 'bazaar'; S.ui.md = {}; renderModal(); },
  caravanMode: () => { S.ui.modal = null; S.ui.pending = null; S.ui.mode = 'caravan'; renderModal(); renderGame(); },
  coinBuy: el => send({ type: 'build', what: 'coinbuy', at: el.dataset.k }),
  openRealm: () => { S.ui.buildOpen = false; S.ui.modal = 'realm'; S.ui.md = {}; renderModal(); },
  wallMode: () => { S.ui.modal = null; S.ui.pending = null; S.ui.mode = 'wall'; renderModal(); renderGame(); },
  wardenMode: () => { S.ui.modal = null; S.ui.pending = null; S.ui.mode = 'warden'; renderModal(); renderGame(); },
  wAct: el => send({ type: 'build', what: el.dataset.w, at: +el.dataset.at }),
  wChase: el => { S.ui.modal = null; renderModal(); send({ type: 'chaseBandit', at: +el.dataset.at }); },
  hallUp: el => send({ type: 'build', what: 'hall', at: el.dataset.h }),
  menu: () => { S.ui.modal = 'menu'; S.ui.md = {}; renderModal(); },
  viewOffer: () => { S.ui.modal = 'viewOffer'; S.ui.dismissedOffer = null; renderModal(); },
  showResult: () => { S.ui.overHidden = false; renderModal(); },
  confirmPending: () => {
    const v = S.view, pend = S.ui.pending;
    if (!pend) return;
    S.ui.pending = null; S.ui.mode = null;
    if (pend.kind === 'bandit') {
      const hid = pend.id;
      const sea = v.board.hexes[hid].terrain === 'sea';
      const targets = stealTargets(S.role !== 'client' && H.state ? H.state : v, S.me, hid);
      if (targets.length > 1) { S.ui.modal = 'steal'; S.ui.md = { hex: hid, targets }; renderGame(); return renderModal(); }
      return send({ type: 'moveBandit', hex: hid, target: targets[0] });
    }
    send(pend.action);
  },
  sail: () => { S.ui.mode = S.ui.mode === 'sail' ? null : 'sail'; S.ui.sailFrom = null; S.ui.pending = null; renderGame(); },
  cancelPending: () => { S.ui.pending = null; renderGame(); },
  openLog: () => { S.ui.modal = 'log'; renderModal(); },
  counterOpen: () => { const o = S.view.offer; S.ui.counter = { id: o.id, give: { ...o.give }, get: { ...o.get } }; renderModal(); },
  counterBack: () => { S.ui.counter = null; renderModal(); },
  cGive: el => { const c = S.ui.counter, k = el.dataset.k; c.give[k] = Math.max(0, Math.min(9, (c.give[k] || 0) + +el.dataset.d)); if (c.give[k]) c.get[k] = 0; renderModal(); },
  cGet: el => { const c = S.ui.counter, k = el.dataset.k; const have = S.view.players[S.me].res[k]; c.get[k] = Math.max(0, Math.min(have, (c.get[k] || 0) + +el.dataset.d)); if (c.get[k]) c.give[k] = 0; renderModal(); },
  counterGo: () => { const c = S.ui.counter; S.ui.counter = null; send({ type: 'respondTrade', id: S.view.offer.id, accept: true, give: c.give, get: c.get }); },
  goldStep: el => { const k = el.dataset.k, sel = S.ui.md.gold; sel[k] = Math.max(0, sel[k] + +el.dataset.d); renderModal(); },
  goldGo: () => { const res = S.ui.md.gold; S.ui.md = {}; send({ type: 'pickGold', res }); },
  setMode: el => {
    H.lobby.opts.mode = el.dataset.v;
    H.lobby.opts.vpToWin = suggestedVP(H.lobby.opts);
    H.lobby.opts.map = el.dataset.v === 'voyages' ? 'preset:first' : 'random';
    hostBroadcast(); saveSession(); render();
  },
  closeModal: () => {
    const fm = forcedModal(S.view);
    if (S.view && S.view.offer && (fm === 'incoming' || fm === 'myOffer')) S.ui.dismissedOffer = S.view.offer.id;
    if (fm === 'over') S.ui.overHidden = true;
    S.ui.modal = null; S.ui.md = {}; renderModal();
  },
  zoomIn: () => { const f = boardFit(); zoomAt(f.L + (f.W - f.L - f.R) / 2, f.T + (f.H - f.T - f.B) / 2, 1.3); },
  zoomOut: () => { const f = boardFit(); zoomAt(f.L + (f.W - f.L - f.R) / 2, f.T + (f.H - f.T - f.B) / 2, 1 / 1.3); },
  zoomReset: () => { S.ui.zoom = { k: 1, x: 0, y: 0 }; applyZoom(); },
  discStep: el => { const k = el.dataset.k, d = +el.dataset.d, sel = S.ui.md.discard; const pp = S.view.players[S.me]; const have = RES.includes(k) ? pp.res[k] : (pp.wares[k] || 0); sel[k] = sel[k] || 0; sel[k] = Math.max(0, Math.min(have, sel[k] + d)); renderModal(); },
  discardGo: () => { const res = S.ui.md.discard; S.ui.md = {}; send({ type: 'discard', res }); },
  stealGo: el => { const { hex } = S.ui.md; if (hex === undefined) return; S.ui.modal = null; S.ui.md = {}; renderModal(); send({ type: 'moveBandit', hex, target: +el.dataset.t }); },
  respond: el => { S.ui.counter = null; send({ type: 'respondTrade', id: S.view.offer.id, accept: el.dataset.a === '1' }); },
  confirmTrade: el => send({ type: 'confirmTrade', id: S.view.offer.id, with: +el.dataset.w }),
  cancelOffer: () => send({ type: 'cancelTrade' }),
  tradeTab: el => { S.ui.md.tab = el.dataset.t; renderModal(); },
  kMove: el => { S.ui.modal = null; S.ui.mode = 'kmove'; S.ui.kFrom = +el.dataset.at; renderModal(); renderGame(); },
  ppOpen: el => { S.ui.md = { pp: el.dataset.c }; const C = PROG[el.dataset.c]; if (!C.need || ['merchant', 'bandit', 'edge', 'knight', 'hex2'].includes(C.need)) { S.ui.modal = null; S.ui.md = {}; renderModal(); return send({ type: 'playProg', card: el.dataset.c }); } renderModal(); },
  peekTake: el => { const md = S.ui.md, i = +el.dataset.i, n = S.view.pick.n; const at = md.take.indexOf(i); if (at >= 0) md.take.splice(at, 1); else { if (md.take.length >= n) md.take.shift(); md.take.push(i); } renderModal(); },
  peekGo: () => { const v = S.view, md = S.ui.md, pk = v.pick; const take = pk.card === 'snoop' ? md.take.map(i => v.players[pk.target].prog[i].type) : md.take.map(i => md.list[i]); S.ui.md = {}; send({ type: 'pickTarget', take }); },
  ppPick: el => { S.ui.md.k = el.dataset.k; renderModal(); },
  ppTarget: el => { S.ui.md.t = +el.dataset.t; renderModal(); },
  ppDie: el => { const d = S.ui.md.dice, i = +el.dataset.i; d[i] = Math.min(6, Math.max(1, d[i] + +el.dataset.d)); renderModal(); },
  ppBack: () => { S.ui.md = {}; renderModal(); },
  ppGo: el => { const card = S.ui.md.pp, args = JSON.parse(el.dataset.args || '{}'); S.ui.modal = null; S.ui.md = {}; renderModal(); send({ type: 'playProg', card, ...args }); },
  trimGo: el => { send({ type: 'trimProg', card: el.dataset.c }); setTimeout(renderModal, 60); },
  cancelPick: () => send({ type: 'cancelPick' }),
  tgAdd: el => { const md = S.ui.md, k = el.dataset.k; const pp = S.view.players[S.me]; const have = RES.includes(k) ? pp.res[k] : (pp.wares[k] || 0); md.give[k] = Math.min(have, (md.give[k] || 0) + 1); md.get[k] = 0; sfx('card'); renderModal(); },
  tgSub: el => { const md = S.ui.md, k = el.dataset.k; md.give[k] = Math.max(0, (md.give[k] || 0) - 1); renderModal(); },
  tkAdd: el => { const md = S.ui.md, k = el.dataset.k; md.get[k] = Math.min(9, (md.get[k] || 0) + 1); md.give[k] = 0; sfx('card'); renderModal(); },
  tkSub: el => { const md = S.ui.md, k = el.dataset.k; md.get[k] = Math.max(0, (md.get[k] || 0) - 1); renderModal(); },
  tradeClear: () => { const md = S.ui.md; md.give = {}; md.get = {}; md.bgive = md.bget = null; renderModal(); },
  giveStep: el => { const md = S.ui.md, k = el.dataset.k; const have = S.view.players[S.me].res[k]; md.give[k] = Math.max(0, Math.min(have, (md.give[k] || 0) + +el.dataset.d)); if (md.give[k]) md.get[k] = 0; renderModal(); },
  getStep: el => { const md = S.ui.md, k = el.dataset.k; md.get[k] = Math.max(0, Math.min(9, (md.get[k] || 0) + +el.dataset.d)); if (md.get[k]) md.give[k] = 0; renderModal(); },
  offerGo: () => { const { give, get } = S.ui.md; S.ui.modal = null; S.ui.md = {}; send({ type: 'offerTrade', give, get }); },
  bgive: el => { S.ui.md.bgive = el.dataset.k; if (S.ui.md.bget === el.dataset.k) S.ui.md.bget = null; renderModal(); },
  bget: el => { S.ui.md.bget = el.dataset.k; renderModal(); },
  bankGo: () => { send({ type: 'bankTrade', give: S.ui.md.bgive, get: S.ui.md.bget }); setTimeout(renderModal, 50); },
  playCard: el => {
    const c = el.dataset.c;
    if (c === 'windfall' || c === 'monopoly') { S.ui.md = { pick: c, sel: [] }; return renderModal(); }
    S.ui.modal = null; S.ui.md = {};
    send({ type: 'playCard', card: c });
  },
  cardPick: el => {
    const md = S.ui.md, k = el.dataset.k;
    if (md.pick === 'monopoly') md.sel = [k];
    else { if (md.sel.length >= 2) md.sel = []; md.sel.push(k); }
    renderModal();
  },
  cardBack: () => { S.ui.md = {}; renderModal(); },
  cardGo: () => { const { pick, sel } = S.ui.md; S.ui.modal = null; S.ui.md = {}; send({ type: 'playCard', card: pick, res: sel[0], res2: sel[1] }); },
  navbar: el => { S.settings.navbar = el.dataset.v === '1'; LS.set('navbar', S.settings.navbar); if (document.fullscreenElement) document.exitFullscreen().then(() => { fullLeft = false; setTimeout(goFull, 200); }).catch(() => {}); renderModal(); },
  full: el => { S.settings.full = el.dataset.v === '1'; LS.set('full', S.settings.full); if (S.settings.full) goFull(); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); renderModal(); },
  sound: el => { S.settings.sound = FX.sound = el.dataset.v === '1'; LS.set('sound', S.settings.sound); renderModal(); },
  setFollow: el => { S.settings.follow = el.dataset.v === '1'; LS.set('follow', S.settings.follow); renderModal(); },
  botSpeed: el => { S.settings.botSpeed = el.dataset.v; LS.set('botSpeed', el.dataset.v); renderModal(); },
  dismissRotate: () => { S.ui.rotateDismissed = true; LS.set('rotateOk', true); checkRotate(); },
};
function saveName() {
  const el = document.getElementById('nm');
  if (el) { const n = el.value.trim().slice(0, 16); if (n) LS.set('name', n); else if (!LS.get('name')) LS.set('name', 'Player'); }
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el); }
});
// tapping the dim backdrop closes optional modals
$modal.addEventListener('click', e => {
  if (e.target !== $modal) return;
  const forced = forcedModal(S.view);
  if (forced === 'discard' || forced === 'over' || S.ui.modal === 'steal') return;
  ACT.closeModal();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && S.screen === 'join') ACT.join();
  if (e.key === 'Escape' && S.screen === 'game' && S.ui.pending) ACT.cancelPending();
});
document.addEventListener('contextmenu', e => { if (S.screen === 'game' && S.ui.pending) { e.preventDefault(); ACT.cancelPending(); } });

// ---------------- boot ----------------
// Decode every painted image up front so the board never waits on one mid-game.
const ART_KEEP = [];
(async () => { const { ARTMAP } = await import('./artmap.js'); for (const n of Object.keys(ARTMAP)) { const im = new Image(); im.decoding = 'async'; im.src = artUrl(n); ART_KEEP.push(im); im.decode?.().catch(() => {}); } })();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));
}
(function boot() {
  const sess = LS.get('session');
  const join = new URLSearchParams(location.search).get('join');
  if (join) { S.screen = 'join'; return render(); }
  try {
    if (sess && (sess.role === 'host' || sess.role === 'solo')) {
      const sv = LS.get('host');
      if (sv && sv.state && sv.state.phase !== 'over') return hostOpen(sv.role, true);
    } else if (sess && sess.role === 'client' && sess.code) return clientJoin(sess.code, true);
  } catch (e) { console.error(e); clearSession(); }
  render();
})();
window.__hx = { S, H, C, apply, send, renderGame, bots: () => scheduleBots(), refresh: () => { refreshHostView(); renderGame(); } };
