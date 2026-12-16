// Hexstead app: screens, host/client controllers, game UI.
import { RES, RES_INFO, MAPS, PRESETS, TERRAIN, compactBoard, expandBoard, isLand, VOYAGE_MAPS, VOYAGE_PRESETS } from './board.js';
import {
  createGame, apply, viewFor, COST, COLORS, DEV_INFO, legalVillages, legalRoads, legalTowns, legalShips, movableShips, shipMoveTargets,
  harborRatios, banditAllowed, sumRes, fmt,
  LIGHT_STAGES, stormable, clothVP,
  edgeCost, COST_BRIDGE, caravanTargets, COIN_PRICE, CARAVAN_MAX,
  HALLS, RAID_LEN, legalWardenSpots, myWardens, defenseOf, raidStrength, chaseTargets, wardenMaxRank, costOf,
} from './engine.js';
import { needsBotAction } from './ai.js';
import { renderBoard, hexCenterOnScreen, resIcon, pieceIcon, portrait, wardenShape , hasArt, artUrl } from './render.js';
import { sfx, FX, rollDice, fly, floatText, floatAt } from './fx.js';
import { HostNet, ClientNet, newCode } from './net.js';

const VERSION = '4.0.0';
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
  settings: { botSpeed: LS.get('botSpeed', 'normal'), sound: LS.get('sound', true), full: LS.get('full', true) },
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
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.screen === 'game') keepAwake(); });

const logText = t => esc(String(t).replace(/\bclay\b/g, 'brick').replace(/\bClay\b/g, 'Brick'));
const resChip = (k, n) => `<span class="chip" style="--rc:${RES_INFO[k].color}">${resIcon(k, 20)}${n > 1 ? '×' + n : ''}</span>`;
const resList = r => RES.filter(k => r[k]).map(k => resChip(k, r[k])).join('') || '<i>nothing</i>';
const EXPANSIONS = [
  { id: 'wardens', icon: '🪖', name: 'Wardens & Raiders', pts: 2, desc: 'Guard your towns from raider fleets with wardens, and raise three Halls for perks.' },
  { id: 'caravans', icon: '🐪', name: 'Rivers & Caravans', pts: 1, desc: 'Bridge a river for coins, spend coins at the bazaar, send camel caravans.' },
  { id: 'fleets', icon: '🧭', name: 'Explorer Fleets', pts: 2, voyages: true, desc: 'Rescue stranded crews, find treasure in the Mist, fit faster sails.' },
  { id: 'isles', icon: '🗼', name: 'Isle Landmarks', pts: 2, voyages: true, desc: 'Trade cloth with weavers, storm pirate forts, build a lighthouse.' },
];
function suggestedVP(o) { return (o.mode === 'voyages' ? 12 : 10) + EXPANSIONS.reduce((s, x) => s + (o[x.id] && (!x.voyages || o.mode === 'voyages') ? x.pts : 0), 0); }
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
  render();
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
  let delay = H.state.phase === 'setup' ? (fast ? 250 : 650) : (fast ? 300 : 850);
  if (action && action.type === 'roll') delay += fast ? 100 : 350;
  if (!action) { H.botTimer = setTimeout(scheduleBots, 1500); return; } // waiting on humans
  H.botTimer = setTimeout(() => {
    if (!H.state) return;
    const again = needsBotAction(H.state);
    if (!again || again[0] !== pid || !again[1]) return scheduleBots();
    const r = apply(H.state, pid, again[1]);
    if (!r.ok) {
      console.warn('bot action failed', again[1], r.error);
      // keep the game moving
      if (H.state.phase === 'main' && H.state.current === pid) apply(H.state, pid, H.state.offer ? { type: 'cancelTrade' } : { type: 'endTurn' });
      else if (H.state.phase === 'extra') apply(H.state, pid, { type: 'endTurn' });
      else if (H.state.offer && again[1].type === 'respondTrade') apply(H.state, pid, { type: 'respondTrade', id: H.state.offer.id, accept: false });
    }
    hostChanged();
  }, delay);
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
    if (m.fatal) { leaveGame(); }
  }
}
function send(action) {
  if (S.role === 'client') { if (!C.net.send({ t: 'action', action })) toast('Reconnecting… try again in a moment', true); return; }
  const r = hostAct(S.me, action);
  if (!r.ok) toast(r.error, true);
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
function goFull() {
  const d = document.documentElement;
  if (IOS || !S.settings.full || document.fullscreenElement || !d.requestFullscreen) return;
  d.requestFullscreen({ navigationUI: 'hide' }).then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} }).catch(() => {});
}
let fullLeft = false; // if the player backs out of full screen, don't force it again until the next game
document.addEventListener('pointerup', () => { if ((S.screen === 'game' || S.screen === 'lobby') && !fullLeft) goFull(); }, { passive: true });
document.addEventListener('fullscreenchange', () => setTimeout(() => { if (!document.fullscreenElement) fullLeft = true; pinPage(); if (S.screen === 'game') renderGame(); }, 120));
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
        <label class="field">Game code<input class="text" id="code" maxlength="4" value="${esc(pre)}" placeholder="ABCD" style="text-transform:uppercase;letter-spacing:6px;font-size:24px;text-align:center" autocapitalize="characters" autocomplete="off"></label>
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
      <div class="nm">${esc(s.name)} ${s.type === 'bot' ? '🤖' : s.type === 'host' ? '👑' : '📱'} ${s.connected === false ? '<span class="dot-off">offline</span>' : ''}${i === mySeat ? ' <span class="muted">(you)</span>' : ''}</div>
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
    ? `<div class="card"><h3>Game code</h3><div class="code">${esc(L.code)}</div>
        <div class="muted" style="text-align:center">${isHost ? (S.netStatus === 'online' ? '🟢 Open for players' : '🟡 Opening…') : '🟢 Connected'}</div>
        <p class="muted">On the other phone: open Hexstead → <b>Join a Game</b> → enter this code.</p>
        ${isHost ? `<button class="btn alt small" data-act="share">Share invite link</button>` : ''}
      </div>`
    : '';
  const keepScroll = document.querySelector('.lobby .lcol')?.scrollTop || 0;
  setTimeout(() => { const lc = document.querySelector('.lobby .lcol'); if (lc && keepScroll) lc.scrollTop = keepScroll; }, 0);
  $app.innerHTML = `<div class="screen"><div class="lobby">
    <div class="lcol">${left}
      <div class="card"><h3>Game setup</h3>
        <div class="modepick">${[['classic', '🏝️', 'Classic', 'One big island. Build, trade and race to the goal.'], ['voyages', '⛵', 'Voyages', 'Several islands. Sail ships, explore the Mist, settle outer isles for bonus points.']].map(([k, ic, nm, d]) => `<button class="modecard ${(L.opts.mode || 'classic') === k ? 'on' : ''}" ${isHost ? `data-act="setMode" data-v="${k}"` : 'disabled'}><span class="mi">${hasArt('mode_' + k) ? AIMG('mode_' + k, 'mimg') : ic}</span><span class="mt"><b>${nm}</b><small>${d}</small></span></button>`).join('')}</div>
        <div class="row" style="margin:8px 0 4px"><span class="grow"><b>Map</b> <span class="muted">${n} players</span></span>${mapSel}</div>
        <div class="xhead"><b>Expansions</b> <span class="muted">Optional. Turn on any mix; they all work together.</span></div>
        <div class="xlist">${EXPANSIONS.map(x => { const locked = x.voyages && L.opts.mode !== 'voyages'; const on = !!L.opts[x.id] && !locked; return `<label class="xcard ${on ? 'on' : ''} ${locked ? 'locked' : ''}"><input type="checkbox" class="xopt" data-x="${x.id}" ${on ? 'checked' : ''} ${isHost && !locked ? '' : 'disabled'}><span class="xi">${hasArt('x_' + x.id) ? AIMG('x_' + x.id, 'mimg') : x.icon}</span><span class="xt"><b>${x.name}</b><small>${x.desc}</small></span><span class="xm"><span class="pts">+${x.pts} pts</span>${x.voyages ? `<span class="req">${locked ? 'Needs Voyages' : 'Voyages'}</span>` : ''}<span class="sw"></span></span></label>`; }).join('')}</div>
        <div class="row goalrow"><span class="grow"><b>Points to win</b> <span class="muted">suggested ${suggestedVP(L.opts)}</span></span>${isHost ? `<button class="btn tiny alt" data-act="vp" data-v="${Math.max(6, L.opts.vpToWin - 1)}">−</button><b class="goalv">${L.opts.vpToWin}</b><button class="btn tiny alt" data-act="vp" data-v="${Math.min(25, L.opts.vpToWin + 1)}">+</button>` : `<b class="goalv">${L.opts.vpToWin}</b>`}</div>
        <div class="xhead"><b>House rules</b></div>
        <label class="toggle"><input type="checkbox" id="friendly" ${L.opts.friendlyBandit ? 'checked' : ''} ${isHost ? '' : 'disabled'}> Friendly bandit <span class="muted">(can't target players with 2 or fewer points)</span></label>
        ${n >= 5 ? `<label class="toggle"><input type="checkbox" id="extra" ${L.opts.extraBuild ? 'checked' : ''} ${isHost ? '' : 'disabled'}> Extra build phase <span class="muted">(others may build after each turn)</span></label>` : ''}
      </div>
    </div>
    <div class="card" style="display:flex;flex-direction:column;min-height:0">
      <h3>Players (${n}/6)</h3>
      <div style="flex:1;overflow:auto">${seatHtml}</div>
      ${!isHost && mySeat >= 0 ? `<div class="row" style="margin:6px 0"><span class="muted">Your color</span><div class="colors">${COLORS.map(c => `<button class="${L.seats[mySeat].color === c.id ? 'on' : ''} ${used.has(c.id) && L.seats[mySeat].color !== c.id ? 'taken' : ''}" style="background:${c.hex}" data-act="myColor" data-c="${c.id}"></button>`).join('')}</div></div>` : ''}
      <div class="row" style="margin-top:6px">
        ${isHost && n < 6 ? `<button class="btn alt small" data-act="addBot">+ Computer</button>` : ''}
        <span class="grow"></span>
        <button class="btn alt small" data-act="leave">Leave</button>
        ${isHost ? `<button class="btn green" data-act="start" ${n < 2 ? 'disabled' : ''}>Start game</button>` : '<span class="muted">Waiting for host to start…</span>'}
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
    else t.edgeTargets = legalRoads(v, me, v.setup.lastVertex);
  } else if (v.phase === 'roadwork' && v.current === me) {
    const p = v.players[me];
    if (p.roadsLeft) t.edgeTargets = legalRoads(v, me);
    if (p.shipsLeft) t.shipTargets = legalShips(v, me);
  } else if (v.phase === 'bandit' && v.current === me) {
    let hs = v.board.hexes.filter(h => banditAllowed(v, me, h.id)).map(h => h.id);
    if (!hs.length) hs = v.board.hexes.filter(h => h.id !== v.bandit && isLand(h.terrain)).map(h => h.id);
    t.hexTargets = new Set(hs);
  } else if (canBuildNow(v)) {
    if (ui.mode === 'road') t.edgeTargets = legalRoads(v, me);
    if (ui.mode === 'ship') t.shipTargets = legalShips(v, me);
    if (ui.mode === 'village') t.vertexTargets = legalVillages(v, me, false);
    if (ui.mode === 'town') t.vertexTargets = legalTowns(v, me);
    if (ui.mode === 'warden') t.vertexTargets = legalWardenSpots(v, me);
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
function statusText(v) {
  const me = S.me, cur = v.players[v.current];
  const mine = v.current === me;
  const pend = S.ui.pending;
  if (pend) return [pend.label, 'Tap Confirm, or pick a different spot.'];
  switch (v.phase) {
    case 'setup': return mine ? (v.setup.step === 'village' ? ['Place a village', v.options.voyages ? 'Starting villages go on the home island.' : 'Your second village pays out its neighbors.'] : ['Place a road', 'Next to your new village.']) : [`${esc(cur.name)} is settling…`, 'Setup'];
    case 'roll': return mine ? ['Your turn: roll!', v.players[me].dev.some(d => d.type === 'militia' && d.turn < v.turn) && !v.devPlayed ? 'You may play a Militia first.' : ''] : [`${esc(cur.name)} is rolling…`, ''];
    case 'discard': return v.discard && me in v.discard ? [`Discard ${v.discard[me]} cards`, ''] : ['Waiting on discards…', Object.keys(v.discard || {}).map(pname).join(', ')];
    case 'gold': return v.goldPick && me in v.goldPick ? ['Gold! Pick resources', ''] : ['Miners are choosing…', ''];
    case 'bandit': return mine ? [v.options.voyages ? 'Move the bandit or raider' : 'Move the bandit', 'Tap a glowing tile.'] : [`${esc(cur.name)} moves the bandit…`, ''];
    case 'roadwork': return mine ? [`Place ${v.roadBuilding} free ${v.options.voyages ? 'road/ship' : 'road'}${v.roadBuilding > 1 ? 's' : ''}`, ''] : [`${esc(cur.name)} is building…`, ''];
    case 'main': return mine ? (S.ui.mode === 'sail' ? (S.ui.sailFrom == null ? ['Set sail', 'Tap a ship at the loose end of a line.'] : ['Set sail', 'Tap where the ship should go.']) : S.ui.mode ? [`Tap where to build`, 'Tap the button again to cancel.'] : ['Build, trade, or end turn', '']) : [`${esc(cur.name)}'s turn`, v.offer ? 'Trading…' : ''];
    case 'extra': return v.extra.queue[0] === me ? ['Extra build phase', 'Build now, or pass.'] : [`${pname(v.extra.queue[0])} may build…`, 'Extra build'];
    case 'over': return [`${esc(v.players[v.winner].name)} wins!`, ''];
  }
  return ['', ''];
}
const PIPS_DIE = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const dieHtml = (n, red) => `<div class="die ${red ? 'r' : ''}">${Array.from({ length: 9 }, (_, i) => PIPS_DIE[n].includes(i + 1) ? '<i></i>' : '<span></span>').join('')}</div>`;

// Turn new log entries into sounds and animations.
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
        const st = document.getElementById('statusdice'); if (st) st.innerHTML = dieHtml(e.dice[0], false) + dieHtml(e.dice[1], true);
        if (e.dice[0] + e.dice[1] === 7) sfx('seven');
        // resources fly from tiles
        let k = 0, mine = false;
        const sum = e.dice[0] + e.dice[1];
        for (const hid of e.hexes || []) {
          const hx = v.board.hexes[hid];
          if (!hx || !hx.token) continue;
          const r = TERRAIN[hx.terrain] && TERRAIN[hx.terrain].res;
          for (const vid of hx.vertices) {
            const b = v.buildings[vid];
            if (!b) continue;
            const from = hexCenterOnScreen(hid);
            const n = b.type === 'town' ? 2 : 1;
            const icon = r ? resIcon(r, 30) : '💰';
            if (from) setTimeout(() => floatAt(from.x + (Math.random() - 0.5) * 30, from.y - 30 - (k % 3) * 14, `+${n} ${r ? resIcon(r, 16) : '💰'}`, v.players[b.owner].color), k * 60);
            if (b.owner === me && r) { mine = true; for (let i = 0; i < n; i++) fly(from, document.querySelector(`.rc[data-r="${r}"]`) || chipOf(me), `<span>${icon}</span>`, (k++) * 90); }
            else fly(from, chipOf(b.owner), `<span>${icon}</span>`, (k++) * 90);
          }
        }
        if (k) setTimeout(() => sfx('res'), 500);
        void sum; void mine;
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
        if (e.to === me) toast(`You took 1 ${RES_INFO[e.secret].icon} ${RES_INFO[e.secret].name} from ${pname(e.from)}`);
        if (e.from === me) toast(`${pname(e.to)} took your ${RES_INFO[e.secret].icon} ${RES_INFO[e.secret].name}`, true);
      }
    } else if (e.kind === 'bandit') { if (e.hex !== undefined) fresh.h.add(e.hex); sfx('steal'); }
    else if (e.kind === 'trade') { sfx('trade'); if (e.from !== me && e.to !== me) toast(e.t); else if (e.to === me) toast(e.t); }
    else if (e.kind === 'bonus') { sfx('bonus'); toast(e.t); }
    else if (e.kind === 'discover') { fresh.h.add(e.hex); sfx('reveal'); toast(e.t); }
    else if (e.kind === 'gold') { if (e.pid !== me) floatText(chipOf(e.pid), '+💰'); else sfx('res'); }
    else if (e.kind === 'win') sfx('win');
    else if (e.kind === 'turn' && e.pid === me) { sfx('turn'); buzz(80); }
  }
  return fresh;
}

function renderGame() {
  if (S.ui.gesturing) { S.ui.renderPending = true; return; }
  const v = S.view;
  if (!v) return;
  const me = S.me, p = v.players[me];
  const ui = S.ui;
  if (!canBuildNow(v)) ui.mode = null;
  // a pending placement only survives while it is still legal
  if (ui.pending && ui.pending.seq !== v.seq) ui.pending = null;
  const targets = computeTargets(v);
  const newEntries = v.log.filter(e => e.i > ui.lastLog);
  const firstLoad = ui.lastLog === -1;
  if (newEntries.length) ui.lastLog = Math.max(...v.log.map(e => e.i));
  // prompt chime for discards/setup
  const actors = v.phase === 'discard' ? Object.keys(v.discard || {}).map(Number) : v.phase === 'gold' ? Object.keys(v.goldPick || {}).map(Number) : [myTurnActor(v)];
  const key = actors.includes(me) && v.phase !== 'over' ? `${v.turn}-${v.phase}-${v.setup && v.setup.idx}` : '';
  if (key && key !== ui.promptKey && !firstLoad && ['discard', 'gold', 'extra'].includes(v.phase) || (key && key !== ui.promptKey && v.phase === 'setup' && v.setup.step === 'village' && !firstLoad)) { sfx('turn'); buzz(80); }
  ui.promptKey = key;

  const [st, sub] = statusText(v);
  const mine = v.current === me;
  const phase = v.phase;
  const afford = k => hasRes(p.res, COST[k]);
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
    const av = portrait(q.name, q.color, q.kind === 'bot', 34);
    const pts = q.id === me ? q.vpTotal : q.vp;
    return `<button class="pchip ${turn ? 'cur' : ''} ${q.id === me ? 'me' : ''}" data-act="playerInfo" data-p="${q.id}" style="--pc:${q.color}">
      <span class="av">${av}</span>
      <span class="pn">${esc(q.name)}${off ? ' <span class="off">⚠</span>' : ''}<small>${q.resCount} card${q.resCount === 1 ? '' : 's'}${q.devCount ? ` · ${q.devCount} fortune` : ''}</small></span>
      <span class="vp">${pts} <small>pts</small></span>
    </button>`;
  }).join('');
  const btn = (k, label) => `<button class="bb ${ui.mode === k ? 'on' : ''}" data-act="mode" data-m="${k}" ${can[k] || ui.mode === k ? '' : 'disabled'}><span class="bi">${pieceIcon(k, p.color, 30)}</span><span class="bl"><b>${label}</b><span class="cst">${costHtml(k === 'road' && ui.pending && ui.pending.kind === 'road' ? edgeCost(v, ui.pending.id) : COST[k])}</span></span></button>`;
  const buildBtns = [btn('road', 'Road'), v.options.voyages ? btn('ship', 'Ship') : '', btn('village', 'Village'), btn('town', 'Town'),
    `<button class="bb" data-act="buyCard" ${can.card ? '' : 'disabled'}><span class="bi">${pieceIcon('card', p.color, 30)}</span><span class="bl"><b>Card</b><span class="cst">${costHtml(costOf(v, me, 'card'))}</span></span></button>`,
    v.options.wardens ? `<button class="bb ${ui.mode === 'warden' ? 'on' : ''}" data-act="openRealm"><span class="bi">${pieceIcon(hasArt('btn_realm') ? 'realm' : 'warden', p.color, 30)}</span><span class="bl"><b>Realm</b><span class="cst rd ${v.raid.pos >= RAID_LEN - 2 ? 'raidhot' : ''}">Raiders ${v.raid.pos}/${RAID_LEN}</span></span></button>` : ''].join('');
  let main;
  if (phase === 'roll' && mine) main = `<button class="btn green big pulse" data-act="roll">🎲 Roll</button>`;
  else if (phase === 'extra' && v.extra.queue[0] === me) main = `<button class="btn green big" data-act="endTurn">Pass ▸</button>`;
  else if (phase === 'roadwork' && mine) main = `<button class="btn alt big" data-act="endRoadwork">Skip ▸</button>`;
  else main = `<button class="btn big ${phase === 'main' && mine ? 'gold' : 'alt'}" data-act="endTurn" ${phase === 'main' && mine && !v.offer && !ui.pending ? '' : 'disabled'}>END TURN ▸</button>`;
  const lastLogs = v.log.filter(e => !e.quiet).slice(-3).map(e => `<div class="${e.kind || ''}">${logText(e.t)}</div>`).join('');
  const dice = v.dice ? dieHtml(v.dice[0], false) + dieHtml(v.dice[1], true) : '';
  const netBadge = S.role === 'client' ? (S.netStatus === 'open' ? '🟢' : '🔴') : S.role === 'host' ? (S.netStatus === 'online' ? '🟢' : '🟡') : '';

  let wrap = document.getElementById('zoomer');
  if (!wrap || !document.querySelector('.game')) {
    $app.innerHTML = `<div class="game">
      <div class="boardwrap" id="boardwrap"><div id="zoomer"></div>
        <div id="confirm"></div><div id="banner"></div></div>
      <div class="topbar" id="topbar"><button class="btn tiny alt menub" data-act="menu" aria-label="Menu">☰</button><div class="players" id="players"></div><div class="dice" id="statusdice"></div></div>
      <div class="topstrip" id="topstrip"></div>
      <div class="handcol" id="handcol"></div>
      <div class="players" id="players"></div>
      <div class="buildcol" id="side"></div>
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
  document.getElementById('topstrip').innerHTML = `<span class="goal">GOAL: ${v.options.vpToWin} PTS</span><span class="txt"><b>${st}</b>${sub ? ` <span class="sub">${sub}</span>` : ''}</span>${phase === 'over' ? `<button class="btn tiny gold" data-act="showResult">Results</button>` : ''}${v.offer ? `<button class="btn tiny gold" data-act="viewOffer">Offer</button>` : ''}`;
  document.getElementById('handcol').innerHTML = RES.map(k => `<div class="rc ${p.res[k] ? '' : 'zero'}" data-r="${k}" style="--rc:${RES_INFO[k].color}"><div class="ic">${resIcon(k, 24)}</div><div class="ct">${p.res[k]}</div><div class="nm">${RES_INFO[k].name}</div></div>`).join('')
    + (v.options.caravans ? `<div class="rc coin" data-act="openBazaar" style="--rc:#c9961f"><div class="ic">${pieceIcon('coin', '#f4c542', 22)}</div><div class="ct">${p.coins}</div><div class="nm">Coins</div></div>` : '');
  document.getElementById('side').innerHTML = `${buildBtns}${sailBtn}
    <button class="bb" data-act="openTrade" ${phase === 'main' && mine && !v.offer ? '' : 'disabled'}>${hasArt('btn_trade') ? `<span class="bi">${pieceIcon('trade', p.color, 26)}</span>` : '<span class="bi tr">⇄</span>'}<span class="bl"><b>Trade</b><span class="cst">offer / request</span></span></button>
    <button class="bb" data-act="openCards"><span class="bi">${pieceIcon('card', p.color, 26)}</span><span class="bl"><b>Cards${p.dev.length ? ` (${p.dev.length})` : ''}</b></span></button>
    <div class="mainbtn">${main}</div>`;
  const logOpen = localStorage.getItem('hx_logOpen') === '1';
  const logLines = v.log.filter(e => !e.quiet).slice(logOpen ? -3 : -1).map(e => `<div class="${e.kind || ''}">${logText(e.t)}</div>`).join('');
  document.getElementById('logdock').innerHTML = `<div class="logbox2 ${logOpen ? 'open' : ''}"><div class="lines" data-act="openLog">${logLines}</div><button class="logtog" data-act="logToggle">${logOpen ? '▼ Less' : '▲ Expand'}</button></div>`;
  const fresh = firstLoad ? null : playEvents(v, newEntries);
  wrap.innerHTML = renderBoard(v, {
    ...targets, fit: boardFit(), landscape: window.innerWidth > window.innerHeight, fresh: fresh || undefined, pending: ui.pending, myColor: p.color,
    hotHexes: v.dice && !ui.rolling ? new Set(v.board.hexes.filter(h => h.token === v.dice[0] + v.dice[1] && h.id !== v.bandit).map(h => h.id)) : null,
  });
  applyZoom();
  // confirm bar for a pending placement
  const cf = document.getElementById('confirm');
  if (ui.pending) {
    const pa = ui.pending.action;
    const paid = pa && pa.type === 'stormFort' ? COST.storm : pa && pa.type === 'build' ? (pa.what === 'road' ? edgeCost(v, pa.at) : COST[pa.what]) : null;
    const costTxt = paid ? '(' + RES.filter(k => paid[k]).map(k => `−${paid[k]} ${RES_INFO[k].name}`).join(', ') + ')' : (ui.pending.kind === 'bandit' ? '' : 'free');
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
  const box = id => { const e = document.getElementById(id); return e ? e.getBoundingClientRect() : null; };
  const pl = box('topbar'), side = box('side'), top = box('topstrip'), hand = box('handcol');
  if (H > W) {
    const T = Math.max(top ? top.bottom : 0, pl ? pl.bottom : 0) - R0.top + 4;
    const lowest = Math.min(side ? side.top : R0.bottom, hand ? hand.top : R0.bottom);
    return { W, H, L: 4, R: 4, T, B: Math.max(4, R0.bottom - lowest + 4) };
  }
  const L = hand ? hand.right - R0.left + 2 : 4;
  const R = side ? R0.right - side.left + 2 : 0;
  const lg = box('logdock');
  return { W, H, L, R, T: Math.max(top ? top.bottom : 0, pl ? pl.bottom : 0) - R0.top + 2, B: lg && lg.height ? Math.max(4, R0.bottom - lg.top + 2) : 4 };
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
    // the svg is drawn bigger than the screen (overscan) so panning shows board that is already painted
    const ox = -committed.m * committed.W, oy = -committed.m * committed.H;
    svg.style.transformOrigin = '0 0';
    svg.style.transform = `translate3d(${(z.x - r * committed.x + ox * (r - 1)).toFixed(2)}px, ${(z.y - r * committed.y + oy * (r - 1)).toFixed(2)}px, 0) scale(${r.toFixed(4)})`;
  });
}
function gestureStart() { if (!S.ui.gesturing) { S.ui.gesturing = true; const zw = document.getElementById('zoomer'); committed = { ...S.ui.zoom, m: S.ui.overscan || 0, W: zw ? zw.clientWidth : 0, H: zw ? zw.clientHeight : 0 }; const svg = document.querySelector('#zoomer svg'); if (svg) svg.style.willChange = 'transform'; } }
function gestureEnd() {
  if (!S.ui.gesturing) return;
  S.ui.gesturing = false; committed = null;
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  if (S.ui.renderPending) { S.ui.renderPending = false; renderGame(); } else applyZoom();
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
        const target = document.elementFromPoint(e.clientX, e.clientY);
        const hit = target && target.closest('[data-fort],[data-wv],[data-v],[data-e],[data-h]');
        if (hit) boardTap(hit);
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
    if (pend && pend.id === vid && (pend.kind === 'village' || pend.kind === 'town' || pend.kind === 'warden')) return ACT.confirmPending();
    if (S.ui.mode === 'warden') return setPending({ kind: 'warden', id: vid, action: { type: 'build', what: 'warden', at: vid }, label: 'Station a warden here?' });
    if (v.phase === 'setup') return setPending({ kind: 'village', id: vid, action: { type: 'placeVillage', vertex: vid }, label: 'Place your village here?' });
    if (S.ui.mode === 'village') return setPending({ kind: 'village', id: vid, action: { type: 'build', what: 'village', at: vid }, label: 'Build a village here?' });
    if (S.ui.mode === 'town') return setPending({ kind: 'town', id: vid, action: { type: 'build', what: 'town', at: vid }, label: 'Upgrade to a town?' });
  } else if (el.dataset.e !== undefined) {
    const eid = +el.dataset.e, kind = el.dataset.k || 'road';
    if (pend && pend.id === eid && pend.kind === kind) return ACT.confirmPending();
    if (v.phase === 'setup') return setPending({ kind: 'road', id: eid, action: { type: 'placeRoad', edge: eid }, label: 'Place your road here?' });
    if (v.phase === 'roadwork') return setPending({ kind, id: eid, action: { type: kind === 'ship' ? 'placeShip' : 'placeRoad', edge: eid }, label: `Place a free ${kind} here?` });
    if (S.ui.mode === 'caravan' && kind === 'camel') return setPending({ kind: 'camel', id: eid, action: { type: 'build', what: 'caravan', at: eid }, label: 'Send a caravan here?' });
    if (S.ui.mode === 'road') return setPending({ kind: 'road', id: eid, action: { type: 'build', what: 'road', at: eid }, label: (v.rivers || []).includes(eid) ? 'Build a bridge here?' : 'Build a road here?' });
    if (kind === 'sailfrom') { S.ui.sailFrom = eid; sfx('tap'); return renderGame(); }
    if (S.ui.mode === 'sail' && kind === 'ship') return setPending({ kind: 'ship', id: eid, action: { type: 'moveShip', from: S.ui.sailFrom, to: eid }, label: 'Sail this ship here?' });
    if (S.ui.mode === 'ship') return setPending({ kind: 'ship', id: eid, action: { type: 'build', what: 'ship', at: eid }, label: 'Launch a ship here?' });
  } else if (el.dataset.h !== undefined) {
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
  const o = v.offer;
  if (o && o.from !== S.me && (!o.to || o.to.includes(S.me)) && !(S.me in o.responses) && S.ui.dismissedOffer !== o.id) return 'incoming';
  if (o && o.from === S.me && S.ui.dismissedOffer !== o.id) return 'myOffer';
  return null;
}
function renderModal() {
  const v = S.view;
  const forced = forcedModal(v);
  let m = forced && !['steal', 'menu', 'rules', 'log'].includes(S.ui.modal) ? forced : S.ui.modal;
  if (m === 'viewOffer') m = v && v.offer ? (v.offer.from === S.me ? 'myOffer' : 'viewOffer') : null;
  if (!m) { $modal.className = 'hidden'; $modal.innerHTML = ''; return; }
  $modal.className = '';
  const fn = MODALS[m];
  if (!fn) { S.ui.modal = null; $modal.className = 'hidden'; return; }
  // keep transient modal inputs
  $modal.innerHTML = `<div class="card">${fn(v)}</div>`;
}
function stepper(k, val, max, act, extra = '') {
  return `<div class="stepper"><div class="ic">${resIcon(k, 20)}</div><div class="v">${val}</div>
    <div class="row"><button data-act="${act}" data-k="${k}" data-d="-1">−</button><button data-act="${act}" data-k="${k}" data-d="1" ${max !== null && val >= max ? 'disabled' : ''}>+</button></div>${extra}</div>`;
}
const MODALS = {
  over(v) {
    const ranked = v.players.slice().sort((a, b) => (b.vpTotal ?? b.vp) - (a.vpTotal ?? a.vp));
    const hist = Object.entries(v.rollHist || {}).sort((a, b) => a[0] - b[0]).map(([k, c]) => `${k}:${c}`).join(' · ');
    return `<h2>🏆 ${esc(v.players[v.winner].name)} wins!</h2>
      ${ranked.map((q, i) => `<div class="seat"><span class="sw" style="background:${q.color}"></span><div class="nm">${i + 1}. ${esc(q.name)}</div><b>${q.vpTotal ?? q.vp} pts</b><span class="muted">${(q.dev || []).filter(d => d.type === 'landmark').length ? '🏛️×' + q.dev.filter(d => d.type === 'landmark').length : ''}</span></div>`).join('')}
      <p class="muted">Rolls: ${hist}</p>
      <div class="row">${S.role !== 'client' ? `<button class="btn green" data-act="rematch">Play again</button>` : ''}<button class="btn alt" data-act="leave">Main menu</button><button class="btn alt small" data-act="closeModal">View board</button></div>`;
  },
  discard(v) {
    const need = v.discard[S.me], p = v.players[S.me];
    const sel = S.ui.md.discard || (S.ui.md.discard = { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 });
    const tot = sumRes(sel);
    return `<h3>The bandit strikes! Discard ${need} card${need > 1 ? 's' : ''}</h3>
      <div class="stepgrid">${RES.map(k => stepper(k, sel[k], p.res[k], 'discStep', `<div class="have">have ${p.res[k]}</div>`)).join('')}</div>
      <div class="row" style="margin-top:10px"><span class="grow">${tot} / ${need} selected</span><button class="btn" data-act="discardGo" ${tot === need ? '' : 'disabled'}>Discard</button></div>`;
  },
  steal(v) {
    return `<h3>Steal from whom?</h3><div class="row">${S.ui.md.targets.map(t => `<button class="btn" style="background:${v.players[t].color};color:${v.players[t].color === '#f1ede2' ? '#222' : '#fff'}" data-act="stealGo" data-t="${t}">${esc(v.players[t].name)} (${v.players[t].resCount} 🂠)</button>`).join('')}</div>
      <div class="row" style="margin-top:8px"><button class="btn alt small" data-act="closeModal">Back</button></div>`;
  },
  incoming(v) {
    const o = v.offer, p = v.players[S.me];
    const c = S.ui.counter && S.ui.counter.id === o.id ? S.ui.counter : null;
    const openGive = !sumRes(o.give), openGet = !sumRes(o.get);
    const who = esc(v.players[o.from].name);
    if (c) {
      // build a response: c.give = what they give me, c.get = what I give them
      return `<h3>${openGive ? `${who} wants ${resList(o.get)}. What do you want for it?` : openGet ? `${who} offers ${resList(o.give)}. What will you give?` : `Counter ${who}'s offer`}</h3>
        <div class="muted">You get</div><div class="stepgrid">${RES.map(k => stepper(k, c.give[k] || 0, 9, 'cGive')).join('')}</div>
        <div class="muted" style="margin-top:6px">You give</div><div class="stepgrid">${RES.map(k => stepper(k, c.get[k] || 0, p.res[k], 'cGet', `<div class="have">have ${p.res[k]}</div>`)).join('')}</div>
        <div class="row" style="margin-top:10px"><button class="btn green" data-act="counterGo" ${sumRes(c.give) && sumRes(c.get) && hasRes(p.res, c.get) ? '' : 'disabled'}>Send</button><button class="btn alt small" data-act="counterBack">Back</button><span class="grow"></span><button class="btn small" data-act="respond" data-a="0">Decline</button></div>`;
    }
    const canPay = !openGet && hasRes(p.res, o.get);
    return `<h3>${who} wants to trade</h3>
      <div class="offerline">You get: ${openGive ? '<i>you name it</i>' : resList(o.give)}</div>
      <div class="offerline">You give: ${openGet ? '<i>you name it</i>' : resList(o.get)}</div>
      <div class="row">${openGive || openGet ? `<button class="btn green" data-act="counterOpen">Make an offer</button>` : `<button class="btn green" data-act="respond" data-a="1" ${canPay ? '' : 'disabled'}>Accept</button><button class="btn alt" data-act="counterOpen">Counter</button>`}<button class="btn" data-act="respond" data-a="0">Decline</button>${!openGet && !canPay ? '<span class="muted">You don\'t have the cards.</span>' : ''}</div>`;
  },
  viewOffer(v) {
    const o = v.offer;
    return `<h3>${esc(v.players[o.from].name)}'s offer</h3><div class="offerline">Gives: ${sumRes(o.give) ? resList(o.give) : '<i>open</i>'}</div><div class="offerline">Wants: ${sumRes(o.get) ? resList(o.get) : '<i>open</i>'}</div>
      ${Object.entries(o.responses).map(([pid, r]) => `<div>${pname(+pid)}: ${r.a === 'yes' ? '✅ ' + (r.counter ? 'counter-offer' : 'accepted') : '❌ declined'}</div>`).join('')}
      <button class="btn alt small" data-act="closeModal">Close</button>`;
  },
  myOffer(v) {
    const o = v.offer;
    const p = v.players[S.me];
    const others = v.players.filter(q => q.id !== S.me && (!o.to || o.to.includes(q.id)));
    return `<h3>Your offer</h3><div class="offerline">You give: ${sumRes(o.give) ? resList(o.give) : '<i>open</i>'} · You get: ${sumRes(o.get) ? resList(o.get) : '<i>open</i>'}</div>
      ${others.map(q => { const r = o.responses[q.id]; return `<div class="resp"><span class="sw" style="display:inline-block;width:16px;height:16px;border-radius:50%;background:${q.color}"></span><span class="grow">${esc(q.name)}${r && r.a === 'yes' && r.counter ? `: you give ${resList(r.give)} for ${resList(r.get)}` : ''}</span>${r && r.a === 'yes' ? `<button class="btn green small" data-act="confirmTrade" data-w="${q.id}" ${hasRes(p.res, r.give) ? '' : 'disabled'}>${r.counter ? 'Accept' : 'Trade'}</button>` : r ? '<span>❌</span>' : '<span class="muted">thinking…</span>'}</div>`; }).join('')}
      <div class="row" style="margin-top:8px"><button class="btn alt" data-act="cancelOffer">Cancel offer</button><span class="grow"></span><button class="btn alt small" data-act="closeModal">Hide</button></div>`;
  },
  trade(v) {
    const p = v.players[S.me];
    const md = S.ui.md;
    md.tab = md.tab || 'players';
    md.give = md.give || {}; md.get = md.get || {};
    const tabs = `<div class="seg" style="margin-bottom:8px"><button class="${md.tab === 'players' ? 'on' : ''}" data-act="tradeTab" data-t="players">With players</button><button class="${md.tab === 'bank' ? 'on' : ''}" data-act="tradeTab" data-t="bank">With bank / harbor</button></div>`;
    if (md.tab === 'bank') {
      const ratios = harborRatios(v, S.me);
      return `${tabs}<div class="muted">Give</div><div class="pickgrid">${RES.map(k => `<button class="pick ${md.bgive === k ? 'on' : ''}" style="--rc:${RES_INFO[k].color}" data-act="bgive" data-k="${k}" ${p.res[k] >= ratios[k] ? '' : 'disabled'}><span class="ic">${resIcon(k, 20)}</span>${ratios[k]}:1 (${p.res[k]})</button>`).join('')}</div>
        <div class="muted" style="margin-top:6px">Get 1</div><div class="pickgrid">${RES.map(k => `<button class="pick ${md.bget === k ? 'on' : ''}" style="--rc:${RES_INFO[k].color}" data-act="bget" data-k="${k}" ${md.bgive === k || v.bank[k] < 1 ? 'disabled' : ''}><span class="ic">${resIcon(k, 20)}</span>${RES_INFO[k].name}</button>`).join('')}</div>
        <div class="row" style="margin-top:10px"><button class="btn green" data-act="bankGo" ${md.bgive && md.bget && md.bgive !== md.bget && p.res[md.bgive] >= ratios[md.bgive] ? '' : 'disabled'}>Trade</button><span class="grow"></span><button class="btn alt small" data-act="closeModal">Done</button></div>`;
    }
    const g = sumRes(md.give), w = sumRes(md.get);
    const label = g && w ? 'Offer to everyone' : w ? 'Ask what they want for it' : g ? 'Ask what they\'ll give' : 'Offer';
    return `${tabs}<div class="muted">You give <i>(leave empty to let them name a price)</i></div><div class="stepgrid">${RES.map(k => stepper(k, md.give[k] || 0, p.res[k], 'giveStep', `<div class="have">have ${p.res[k]}</div>`)).join('')}</div>
      <div class="muted" style="margin-top:6px">You want <i>(or leave empty)</i></div><div class="stepgrid">${RES.map(k => stepper(k, md.get[k] || 0, 9, 'getStep')).join('')}</div>
      <div class="row" style="margin-top:10px"><button class="btn green" data-act="offerGo" ${g || w ? '' : 'disabled'}>${label}</button><span class="grow"></span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
  },
  gold(v) {
    const n = Math.min(v.goldPick[S.me], RES.reduce((s, k) => s + v.bank[k], 0));
    const sel = S.ui.md.gold || (S.ui.md.gold = { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 });
    const tot = sumRes(sel);
    const tre = (v.log.slice(-4).some(e => e.t && e.t.includes('sunken treasure')));
    return `<h3>${tre && hasArt('treasure_chest') ? AIMG('treasure_chest', 'h3img') : '💰'} ${tre ? 'Sunken treasure' : 'Gold vein'}! Pick ${n} resource${n > 1 ? 's' : ''}</h3>
      <div class="stepgrid">${RES.map(k => stepper(k, sel[k], Math.min(v.bank[k], sel[k] + n - tot), 'goldStep')).join('')}</div>
      <div class="row" style="margin-top:10px"><span class="grow">${tot} / ${n}</span><button class="btn green" data-act="goldGo" ${tot === n ? '' : 'disabled'}>Take</button></div>`;
  },
  log(v) {
    return `<h3>Game log</h3><div class="logfull">${v.log.filter(e => !e.quiet).slice().reverse().map(e => `<div class="${e.kind || ''}">${logText(e.t)}</div>`).join('')}</div><button class="btn alt small" data-act="closeModal">Close</button>`;
  },
  cards(v) {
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
    return `<h3>Fortune cards</h3>${list || '<p class="muted">No cards yet. Buy one for 🐑🌾🪨.</p>'}
      ${v.devPlayed && mine ? '<p class="muted">You already played a card this turn.</p>' : ''}
      ${v.options.isles ? (() => { const hb = Object.keys(v.buildings).some(x => v.buildings[x].owner === S.me && v.board.vertices[x].harbor); const st = LIGHT_STAGES[p.light]; return `<div class="dev"><div class="art ${hasArt('lighthouse_1') ? 'img' : ''}">${hasArt('lighthouse_1') ? AIMG('lighthouse_' + Math.max(1, p.light), 'lhimg') : '🗼'}</div><div class="d"><b>Lighthouse · stage ${p.light}/4</b>${p.light >= 4 ? 'Lit! +2 points.' : `Four stages, built from a harbor village or town. Lit = +2 points, first lit +1 more${v.lightFirst !== null ? ` (${esc(v.players[v.lightFirst].name)} was first)` : ''}.`}${hb ? '' : ' <i>Needs a building on a harbor.</i>'}</div>${p.light < 4 ? `<button class="btn small" data-act="buildLight" ${canBuildNow(v) && hb && hasRes(p.res, st) ? '' : 'disabled'}>Build ${costHtml(st)}</button>` : ''}</div>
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
    add('📜', 'Fortune cards (hidden)', q.devCount);
    add('⚔️', 'Militia played', q.knights);
    add('🛣️', 'Longest road length', q.longest || 0);
    if (v.longestRoad === q.id) add('🏅', 'Longest Highway', '+2 pts');
    if (v.largestArmy === q.id) add('🏅', 'Largest Militia', '+2 pts');
    if (q.charters && q.charters.length) add('🏴', 'New isles settled', `+${q.charters.length} pts`);
    if (v.options.wardens) { add('🪖', 'Rallied warden strength', defenseOf(v, q.id)); if (q.shields) add('🛡️', 'Realm Shields', `+${q.shields} pts`); }
    if (v.options.caravans) { add('🪙', 'Coins', q.coins); if (v.purse === q.id) add('👛', 'Golden Purse', '+1 pt'); if (v.caravanMaster === q.id) add('🐪', 'Caravan Master', '+1 pt'); }
    if (v.options.fleets) { if (q.rescues) add('🛟', 'Crews rescued', `+${q.rescues} pts`); if (v.cartographer === q.id) add('🧭', 'Cartographer', '+2 pts'); if (q.swift) add('💨', 'Swift Sails', 'fitted'); }
    if (v.options.isles) { add('🧵', 'Cloth (2 = 1 pt)', q.cloth); add('🗼', 'Lighthouse stages', `${q.light}/4`); }
    return `<h3 style="display:flex;align-items:center;gap:8px">${portrait(q.name, q.color, q.kind === 'bot', 34)} ${esc(q.name)}${q.kind === 'bot' ? ` <small class="muted">computer · ${q.difficulty}</small>` : ''}</h3>
      <p style="margin:0 0 6px"><b style="font-size:20px">${mine ? q.vpTotal : q.vp}</b> points${mine ? '' : ' showing'} · goal ${v.options.vpToWin}</p>
      <div class="ilist">${rows.join('')}</div>
      <div class="row" style="margin-top:8px"><span class="grow"></span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
  },
  bazaar(v) {
    const p = v.players[S.me], build = canBuildNow(v);
    const ts = caravanTargets(v);
    const holder = id => id === null || id === undefined ? 'nobody yet' : esc(v.players[id].name);
    return `<h3>🐪 Rivers &amp; Caravans</h3>
      <p class="muted" style="margin:0 0 6px">You have <b>${p.coins} coin${p.coins === 1 ? '' : 's'}</b>. Earn them by bridging the river (bridges cost ${costHtml(COST_BRIDGE)}), building beside it, and sending caravans. Golden Purse (+1 point): most coins, at least 4, now ${holder(v.purse)}. Caravan Master (+1 point): most caravans sent, at least 3, now ${holder(v.caravanMaster)}.</p>
      <b>Buy from the bazaar</b> <span class="muted">(${COIN_PRICE} coins each, ${Math.max(0, 2 - (v.coinBuys || 0))} left this turn)</span>
      <div class="pickgrid" style="margin:6px 0 10px">${RES.map(k => `<button class="pick" style="--rc:${RES_INFO[k].color}" data-act="coinBuy" data-k="${k}" ${build && p.coins >= COIN_PRICE && (v.coinBuys || 0) < 2 && v.bank[k] > 0 ? '' : 'disabled'}><span class="ic">${resIcon(k, 20)}</span>${RES_INFO[k].name}</button>`).join('')}</div>
      <div class="row"><span class="grow"><b>Send a caravan</b> <span class="muted">${costHtml(COST.caravan)} · extends the line from the oasis (${v.camels.length}/${CARAVAN_MAX}). You earn 1 coin, and every other player with a building where it stops earns 1 too.</span></span>
      <button class="btn small green" data-act="caravanMode" ${build && hasRes(p.res, COST.caravan) && ts.length ? '' : 'disabled'}>Send caravan</button></div>
      <div class="row" style="margin-top:8px"><span class="grow"></span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
  },
  realm(v) {
    const p = v.players[S.me], me = S.me;
    const build = canBuildNow(v), mainMine = v.phase === 'main' && v.current === me;
    const str = raidStrength(v), tot = v.players.reduce((a, q) => a + defenseOf(v, q.id), 0);
    const ws = myWardens(v, me).sort((a, b) => (a.v === S.ui.md.sel ? -1 : 0) - (b.v === S.ui.md.sel ? -1 : 0));
    const chase = new Set(chaseTargets(v, me));
    const maxR = wardenMaxRank(v, me);
    const cP = costOf(v, me, 'promote');
    const wRows = ws.map(w => `<div class="dev ${w.v === S.ui.md.sel ? 'sel' : ''}"><div class="art"><svg width="38" height="38" viewBox="-22 -26 44 46">${wardenShape(p.color, w.rank, w.active)}</svg></div>
      <div class="d"><b>Warden · rank ${w.rank}</b>${w.active ? '🔥 Rallied (counts against raiders)' : 'Resting (rally to count)'}</div>
      <div class="row" style="gap:4px;flex-wrap:nowrap">
        ${!w.active ? `<button class="btn small" data-act="wAct" data-w="rally" data-at="${w.v}" ${build && hasRes(p.res, COST.rally) ? '' : 'disabled'}>Rally ${costHtml(COST.rally)}</button>` : ''}
        ${w.rank < 3 ? `<button class="btn small alt" data-act="wAct" data-w="promote" data-at="${w.v}" ${build && w.rank < maxR && w.promoted !== v.turn && hasRes(p.res, cP) ? '' : 'disabled'}>Promote ${costHtml(cP)}</button>` : ''}
        ${chase.has(w.v) ? `<button class="btn small gold" data-act="wChase" data-at="${w.v}" ${mainMine ? '' : 'disabled'}>Chase bandit</button>` : ''}
      </div></div>`).join('');
    const myTown = Object.values(v.buildings).some(b => b.owner === me && b.type === 'town');
    const hallRows = Object.entries(HALLS).map(([k, H]) => {
      const lvl = p.halls[k], holder = v.hallCharter[k];
      const pips = [1, 2, 3, 4].map(i => `<span class="hp ${i <= lvl ? 'on' : ''}">${i}</span>`).join('');
      const others = v.players.filter(q => q.id !== me && q.halls[k]).map(q => `<span style="color:${q.color}">${esc(q.name)} ${q.halls[k]}</span>`).join(' · ');
      const next = lvl < 4 ? H.perks[lvl] || 'Basic hall' : 'Complete';
      return `<div class="dev"><div class="art">${hasArt('hall_' + k) ? AIMG('hall_' + k, 'mimg') : H.icon}</div><div class="d"><b>${H.name}</b> ${pips}${holder !== null ? ` <span class="muted">Charter: ${esc(v.players[holder].name)}</span>` : ''}<br>
        <span class="muted">Next: ${lvl < 4 ? (lvl === 0 ? 'Level 1 (step toward the perks)' : `Level ${lvl + 1}: ${next}`) : 'Complete'}</span>${others ? `<br><small>${others}</small>` : ''}</div>
        ${lvl < 4 ? `<button class="btn small" data-act="hallUp" data-h="${k}" ${build && myTown && p.res[H.res] >= lvl + 1 ? '' : 'disabled'}>Raise ${resIcon(H.res, 13).repeat(lvl + 1)}</button>` : ''}</div>`;
    }).join('');
    return `<h3>🪖 Wardens &amp; Raiders</h3>
      <p class="muted" style="margin:0 0 6px">Raider fleet: <b>${v.raid.pos}/${RAID_LEN}</b> (moves on any roll showing a 1). They attack with <b>${str}</b> (one per town on the board) against <b>${tot}</b> rallied warden strength.
      Win: the strongest defender earns a Realm Shield (+1 point). Lose: town owners with the weakest defense lose half their cards and a Hall level. All wardens rest afterward.</p>
      <div class="row" style="margin-bottom:6px"><b class="grow">Your wardens (${ws.length}/${ws.length + p.wardensLeft})</b><button class="btn small green" data-act="wardenMode" ${build && p.wardensLeft && hasRes(p.res, COST.warden) && legalWardenSpots(v, me).length ? '' : 'disabled'}>+ Station warden ${costHtml(COST.warden)}</button></div>
      ${wRows || '<p class="muted">No wardens yet. Station one on an empty corner next to your road. Wardens block other players\' roads and can chase the bandit off a tile they touch.</p>'}
      <h3 style="margin-top:10px">Halls ${myTown ? '' : '<small class="muted">(need a town)</small>'}</h3>
      ${hallRows}
      <p class="muted" style="margin:4px 0 0">Level n costs n of the hall's resource. First to level 4 in a hall wins its Charter (+2 points).</p>
      <div class="row" style="margin-top:8px"><span class="grow"></span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
  },
  menu(v) {
    const code = S.role === 'host' ? H.lobby.code : S.role === 'client' ? C.code : null;
    return `<h3>Menu</h3>
      <p style="margin:0 0 6px"><b>${v.options.voyages ? '⛵ Voyages' : '🏝️ Classic'}</b>${EXPANSIONS.filter(x => v.options[x.id]).map(x => ` · ${x.icon} ${x.name}`).join('')} · goal ${v.options.vpToWin} pts</p>
      ${code ? `<p>Game code: <b style="font-size:22px;letter-spacing:4px">${esc(code)}</b></p>` : ''}
      ${IOS ? '' : `<div class="row" style="margin-bottom:8px"><span class="grow">Full screen <span class="muted">(hides the phone's status bar)</span></span><div class="seg"><button class="${S.settings.full ? 'on' : ''}" data-act="full" data-v="1">On</button><button class="${!S.settings.full ? 'on' : ''}" data-act="full" data-v="0">Off</button></div></div>`}
      <div class="row" style="margin-bottom:8px"><span class="grow">Sound</span><div class="seg"><button class="${S.settings.sound ? 'on' : ''}" data-act="sound" data-v="1">On</button><button class="${!S.settings.sound ? 'on' : ''}" data-act="sound" data-v="0">Off</button></div></div>
      ${S.role !== 'client' ? `<div class="row" style="margin-bottom:8px"><span class="grow">Computer speed</span><div class="seg"><button class="${S.settings.botSpeed === 'normal' ? 'on' : ''}" data-act="botSpeed" data-v="normal">Normal</button><button class="${S.settings.botSpeed === 'fast' ? 'on' : ''}" data-act="botSpeed" data-v="fast">Fast</button></div></div>` : ''}
      <div class="row" style="margin-bottom:8px"><span class="grow">Bank</span>${RES.map(k => `${resIcon(k, 20)}${v.bank[k]}`).join(' ')}</div>
      <div class="row">
        <button class="btn alt small" data-act="rules">How to play</button>
        <button class="btn alt small" data-act="reload">Reload app</button>
        <button class="btn small" data-act="leaveConfirm">Leave game</button>
        <span class="grow"></span><button class="btn green small" data-act="closeModal">Back to game</button>
      </div>
      ${S.ui.md.confirmLeave ? `<p><b>${S.role === 'client' ? 'You can rejoin from the main menu.' : 'Your game is saved; you can resume it from the main menu.'}</b> <button class="btn tiny" data-act="leaveKeep">Leave</button></p>` : ''}`;
  },
  rules() {
    return `<h3>How to play Hexstead</h3>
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
    <p><b>⛵ Voyages:</b> Ships ${costHtml(COST.ship)} sail along water edges from your village or another ship (roads and ships only connect at your own buildings). Settling a new outer isle earns an Explorer's Charter (+1 point). Building next to the Mist reveals what's there, and land discoveries give you a free card. Gold Veins pay any resource you choose. On a 7 you may move the bandit or the Sea Raider; the raider blocks new ships beside it and robs ship owners. Longest Highway counts roads and ships together.</p>
    <p><b>🗼 Isle Landmarks</b> (Voyages lobby option, +2 points to win): Weaver hamlets on outer isles trade 1 cloth when their number rolls with anyone who has a building on or beside them, or a ship touching them (every 2 cloth = 1 point). Pirate forts guard other coasts: with a ship touching one, storm it for ${costHtml(COST.storm)} once a turn; roll 4+ to land a hit, and 2 hits capture it as your village plus 2 plunder. Build a 4-stage lighthouse from a harbor (Cards panel): lit = +2 points, first lit +1.</p>
    <p><b>🧭 Explorer Fleets</b> (Voyages lobby option, +2 points to win): Stranded crews wait on the coasts of outer isles. Reach one with a ship, road or village to rescue them (+1 point each). Some Mist tiles hide sunken treasure (pick 2 resources). The first player to lift 3 Mist tiles becomes the Cartographer (+2 points). Swift Sails ${costHtml(COST.swift)} (in the Cards panel) let you set sail twice a turn.</p>
    <p><b>🐪 Rivers &amp; Caravans</b> (lobby option, +1 point to win): A river winds across the island. A road along it is a bridge ${costHtml(COST_BRIDGE)} and earns 1 coin; a village or town beside it earns 1 coin too. Send a caravan ${costHtml(COST.caravan)} to extend the camel line from the oasis: you earn 1 coin and every other player with a building at its stop earns 1. Spend ${COIN_PRICE} coins for any resource (twice per turn). Golden Purse (+1): most coins, at least 4. Caravan Master (+1): most caravans, at least 3.</p>
    <p><b>🪖 Wardens &amp; Raiders</b> (lobby option, +2 points to win): Station a warden ${costHtml(COST.warden)} on an empty corner by your road. Wardens block other players' roads. Rally ${costHtml(COST.rally)} to make one count against raiders, promote ${costHtml(COST.promote)} to raise its rank (rank 3 needs Guard Hall 3). A rallied warden touching the bandit's tile can chase it off (you move it and steal). Each roll showing a 1 moves the raider fleet one step; at 7 they land, attacking with one strength per town on the board. If rallied wardens match it, the single strongest defender earns a Realm Shield (+1 point); a tie gives each a fortune card. If not, town owners with the weakest defense lose half their cards and a Hall level. Then every warden rests. <b>Halls</b> (need a town): Market (wool), Scholar (timber), Guard (ore); level n costs n of that resource. Level 2 and 3 give perks, and the first to level 4 in a hall wins its Charter (+2 points).</p>
    </div><button class="btn green small" data-act="closeModal">Got it</button>`;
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
  mode: el => { const m = el.dataset.m; S.ui.mode = S.ui.mode === m ? null : m; render(); },
  buyCard: () => send({ type: 'build', what: 'card' }),
  openTrade: () => { S.ui.modal = 'trade'; S.ui.md = { tab: 'players' }; renderModal(); },
  openCards: () => { S.ui.modal = 'cards'; S.ui.md = {}; renderModal(); },
  buildLight: () => send({ type: 'build', what: 'light' }),
  buySwift: () => send({ type: 'build', what: 'swift' }),
  logToggle: () => { localStorage.setItem('hx_logOpen', localStorage.getItem('hx_logOpen') === '1' ? '0' : '1'); renderGame(); },
  playerInfo: el => { S.ui.modal = 'playerInfo'; S.ui.md = { p: +el.dataset.p }; renderModal(); },
  openBazaar: () => { S.ui.modal = 'bazaar'; S.ui.md = {}; renderModal(); },
  caravanMode: () => { S.ui.modal = null; S.ui.pending = null; S.ui.mode = 'caravan'; renderModal(); renderGame(); },
  coinBuy: el => send({ type: 'build', what: 'coinbuy', at: el.dataset.k }),
  openRealm: () => { S.ui.modal = 'realm'; S.ui.md = {}; renderModal(); },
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
      const cnt = o => v.players[o].resCount > 0 && o !== S.me;
      const targets = sea ? [...new Set(Object.entries(v.ships || {}).filter(([e, o]) => v.board.edges[e].hexes.includes(hid) && cnt(o)).map(([, o]) => o))]
        : [...new Set(v.board.hexes[hid].vertices.map(x => v.buildings[x]).filter(b => b && cnt(b.owner)).map(b => b.owner))];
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
  discStep: el => { const k = el.dataset.k, d = +el.dataset.d, sel = S.ui.md.discard; const have = S.view.players[S.me].res[k]; sel[k] = Math.max(0, Math.min(have, sel[k] + d)); renderModal(); },
  discardGo: () => { const res = S.ui.md.discard; S.ui.md = {}; send({ type: 'discard', res }); },
  stealGo: el => { const { hex } = S.ui.md; S.ui.modal = null; S.ui.md = {}; send({ type: 'moveBandit', hex, target: +el.dataset.t }); },
  respond: el => { S.ui.counter = null; send({ type: 'respondTrade', id: S.view.offer.id, accept: el.dataset.a === '1' }); },
  confirmTrade: el => send({ type: 'confirmTrade', id: S.view.offer.id, with: +el.dataset.w }),
  cancelOffer: () => send({ type: 'cancelTrade' }),
  tradeTab: el => { S.ui.md.tab = el.dataset.t; renderModal(); },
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
  full: el => { S.settings.full = el.dataset.v === '1'; LS.set('full', S.settings.full); if (S.settings.full) goFull(); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); renderModal(); },
  sound: el => { S.settings.sound = FX.sound = el.dataset.v === '1'; LS.set('sound', S.settings.sound); renderModal(); },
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
window.__hx = { S, H, C, apply, send };
