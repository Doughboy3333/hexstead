// Hexstead app: screens, host/client controllers, game UI.
import { RES, RES_INFO, MAPS, PRESETS, TERRAIN, compactBoard, expandBoard } from './board.js';
import {
  createGame, apply, viewFor, COST, COLORS, DEV_INFO, legalVillages, legalRoads, legalTowns,
  harborRatios, banditAllowed, sumRes, fmt,
} from './engine.js';
import { needsBotAction } from './ai.js';
import { renderBoard } from './render.js';
import { HostNet, ClientNet, newCode } from './net.js';

const VERSION = '1.0.1';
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
  settings: { botSpeed: LS.get('botSpeed', 'normal'), sound: LS.get('sound', true) },
};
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
let audioCtx = null;
function chime() {
  if (!S.settings.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    [660, 880].forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.12); g.gain.exponentialRampToValueAtTime(0.15, t + i * 0.12 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.35);
      o.connect(g).connect(audioCtx.destination); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.4);
    });
  } catch (e) {}
}
function buzz(ms = 60) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }
let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.screen === 'game') keepAwake(); });

const resChip = (k, n) => `<span class="chip" style="--rc:${RES_INFO[k].color}">${RES_INFO[k].icon}${n > 1 ? '×' + n : ''}</span>`;
const resList = r => RES.filter(k => r[k]).map(k => resChip(k, r[k])).join('') || '<i>nothing</i>';
const costHtml = c => RES.filter(k => c[k]).map(k => RES_INFO[k].icon.repeat(c[k])).join('');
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
      opts: { map: 'random', vpToWin: 10, friendlyBandit: false, extraBuild: true },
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
      const bkey = H.state.seed + ':' + H.state.board.name;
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
  const L = H.lobby;
  if (L.seats.length < 2) return toast('Add at least one more player', true);
  const n = L.seats.length;
  const mapType = n >= 5 ? 'extended' : 'standard';
  let mapMode = 'random', presetId;
  if (L.opts.map.startsWith('preset:')) {
    const id = L.opts.map.slice(7);
    if (PRESETS[mapType].some(p => p.id === id)) { mapMode = 'preset'; presetId = id; }
  }
  H.state = createGame({
    players: L.seats.map(s => ({ name: s.name, color: colorHex(s.color), kind: s.type === 'bot' ? 'bot' : 'human', difficulty: s.difficulty, clientId: s.clientId })),
    mapType, mapMode, presetId, vpToWin: L.opts.vpToWin, friendlyBandit: L.opts.friendlyBandit, extraBuild: n >= 5 && L.opts.extraBuild,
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
let rsT; window.addEventListener('resize', () => { checkRotate(); clearTimeout(rsT); rsT = setTimeout(() => { if (S.screen === 'game') { S.ui.zoom = { k: 1, x: 0, y: 0 }; renderGame(); } }, 150); });

const LOGO = `<svg viewBox="0 0 200 180"><polygon points="100,6 182,50 182,130 100,174 18,130 18,50" fill="#2c6fa6" stroke="#f6ebcf" stroke-width="8"/>
<polygon points="100,30 160,62 160,118 100,150 40,118 40,62" fill="#dcae2c"/><path d="M40 118 L70 100 L100 112 L130 92 L160 104 L160 118 L100 150 Z" fill="#3f7d3a"/>
<path d="M78 112 L78 82 L100 64 L122 82 L122 112 Z" fill="#c8352b" stroke="#2a1608" stroke-width="5" stroke-linejoin="round"/><rect x="93" y="92" width="14" height="20" fill="#2a1608"/></svg>`;

const SCREENS = {
  home() {
    const sv = LS.get('host');
    const sess = LS.get('session');
    const canResume = sv && sv.state && sv.state.phase !== 'over';
    $app.innerHTML = `<div class="screen home">
      <div class="logo">${LOGO}<h1>Hexstead</h1><div class="tag">Settle the isle. Trade the harvest. Build your way to ten.</div></div>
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
  const presets = PRESETS[mapType];
  const used = new Set(L.seats.map(s => s.color));
  const mySeat = L.seats.findIndex(s => s.clientId === clientId);
  const seatHtml = L.seats.map((s, i) => `<div class="seat">
      <button class="sw" style="background:${colorHex(s.color)}" ${isHost || i === mySeat ? `data-act="cycleColor" data-i="${i}"` : ''} aria-label="color"></button>
      <div class="nm">${esc(s.name)} ${s.type === 'bot' ? '🤖' : s.type === 'host' ? '👑' : '📱'} ${s.connected === false ? '<span class="dot-off">offline</span>' : ''}${i === mySeat ? ' <span class="muted">(you)</span>' : ''}</div>
      ${s.type === 'bot' ? (isHost ? `<div class="seg">${['easy', 'medium', 'hard'].map(d => `<button class="${s.difficulty === d ? 'on' : ''}" data-act="botDiff" data-i="${i}" data-d="${d}">${DIFF[d]}</button>`).join('')}</div>` : `<span class="muted">${DIFF[s.difficulty]}</span>`) : ''}
      ${isHost && i > 0 ? `<button class="btn tiny alt" data-act="removeSeat" data-i="${i}">✕</button>` : ''}
    </div>`).join('');
  const mapSel = isHost ? `<select class="text" id="mapSel">
      <option value="random" ${L.opts.map === 'random' ? 'selected' : ''}>Random island</option>
      ${presets.map(p => `<option value="preset:${p.id}" ${L.opts.map === 'preset:' + p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
    </select>` : `<b>${L.opts.map === 'random' ? 'Random island' : esc((presets.find(p => 'preset:' + p.id === L.opts.map) || {}).name || 'Preset')}</b>`;
  const left = S.role === 'host' || S.role === 'client'
    ? `<div class="card"><h3>Game code</h3><div class="code">${esc(L.code)}</div>
        <div class="muted" style="text-align:center">${isHost ? (S.netStatus === 'online' ? '🟢 Open for players' : '🟡 Opening…') : '🟢 Connected'}</div>
        <p class="muted">On the other phone: open Hexstead → <b>Join a Game</b> → enter this code.</p>
        ${isHost ? `<button class="btn alt small" data-act="share">Share invite link</button>` : ''}
      </div>`
    : `<div class="card"><h3>Play vs Computer</h3><p class="muted">Add up to 5 computer opponents. Two to four players use the Standard Isle; five or six use the Great Isle.</p></div>`;
  $app.innerHTML = `<div class="screen"><div class="lobby">
    <div style="display:flex;flex-direction:column;gap:10px">${left}
      <div class="card"><h3>Rules</h3>
        <div class="row" style="margin-bottom:6px"><span class="grow">Map (${n} players · ${MAPS[mapType].name})</span>${mapSel}</div>
        <div class="row" style="margin-bottom:6px"><span class="grow">Points to win</span>${isHost ? `<div class="seg">${[8, 10, 12, 14].map(v => `<button class="${L.opts.vpToWin === v ? 'on' : ''}" data-act="vp" data-v="${v}">${v}</button>`).join('')}</div>` : `<b>${L.opts.vpToWin}</b>`}</div>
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
function computeTargets(v) {
  const me = S.me, ui = S.ui;
  const t = { vertexTargets: null, edgeTargets: null, hexTargets: null };
  if (v.phase === 'over') return t;
  if (v.phase === 'setup' && v.current === me) {
    if (v.setup.step === 'village') t.vertexTargets = legalVillages(v, me, true);
    else t.edgeTargets = legalRoads(v, me, v.setup.lastVertex);
  } else if (v.phase === 'roadwork' && v.current === me) t.edgeTargets = legalRoads(v, me);
  else if (v.phase === 'bandit' && v.current === me) {
    let hs = v.board.hexes.filter(h => banditAllowed(v, me, h.id)).map(h => h.id);
    if (!hs.length) hs = v.board.hexes.filter(h => h.id !== v.bandit).map(h => h.id);
    t.hexTargets = new Set(hs);
  } else if ((v.phase === 'main' && v.current === me) || (v.phase === 'extra' && v.extra.queue[0] === me)) {
    if (ui.mode === 'road') t.edgeTargets = legalRoads(v, me);
    if (ui.mode === 'village') t.vertexTargets = legalVillages(v, me, false);
    if (ui.mode === 'town') t.vertexTargets = legalTowns(v, me);
  }
  return t;
}
function statusText(v) {
  const me = S.me, cur = v.players[v.current];
  const mine = v.current === me;
  switch (v.phase) {
    case 'setup': return mine ? (v.setup.step === 'village' ? ['Place a village', 'Tap a glowing corner. Second village pays out its neighbors.'] : ['Place a road', 'Tap a glowing side next to your new village.']) : [`${esc(cur.name)} is settling…`, 'Setup round'];
    case 'roll': return mine ? ['Your turn: roll the dice', v.players[me].dev.some(d => d.type === 'militia' && d.turn < v.turn) && !v.devPlayed ? 'You may play a Militia first.' : ''] : [`${esc(cur.name)} is rolling…`, ''];
    case 'discard': return v.discard && me in v.discard ? [`Discard ${v.discard[me]} cards`, 'The bandit came calling.'] : ['Waiting on discards…', Object.keys(v.discard || {}).map(pname).join(', ')];
    case 'bandit': return mine ? ['Move the bandit', 'Tap a glowing tile to block it and steal a card.'] : [`${esc(cur.name)} is moving the bandit…`, ''];
    case 'roadwork': return mine ? [`Place ${v.roadBuilding} free road${v.roadBuilding > 1 ? 's' : ''}`, 'Roadwork card'] : [`${esc(cur.name)} is building roads…`, ''];
    case 'main': return mine ? (S.ui.mode ? [`Tap where to build a ${S.ui.mode}`, 'Tap the button again to cancel.'] : ['Build, trade, or end turn', '']) : [`${esc(cur.name)}'s turn`, v.offer ? 'Trading…' : ''];
    case 'extra': return v.extra.queue[0] === me ? ['Extra build phase', 'Build now, or pass.'] : [`${pname(v.extra.queue[0])} may build…`, 'Extra build phase'];
    case 'over': return [`${esc(v.players[v.winner].name)} wins!`, ''];
  }
  return ['', ''];
}
const PIPS_DIE = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const dieHtml = (n, red, anim) => `<div class="die ${red ? 'r' : ''} ${anim ? 'roll' : ''}">${Array.from({ length: 9 }, (_, i) => PIPS_DIE[n].includes(i + 1) ? '<i></i>' : '<span></span>').join('')}</div>`;

function renderGame() {
  const v = S.view;
  if (!v) return;
  const me = S.me, p = v.players[me];
  const ui = S.ui;
  // clear build mode if no longer valid
  const canBuildNow = (v.phase === 'main' && v.current === me) || (v.phase === 'extra' && v.extra.queue[0] === me);
  if (!canBuildNow) ui.mode = null;
  const targets = computeTargets(v);
  // process new log entries for notifications
  const newEntries = v.log.filter(e => e.i > ui.lastLog);
  const firstLoad = ui.lastLog === -1;
  if (newEntries.length) ui.lastLog = Math.max(...v.log.map(e => e.i));
  let rolled = false;
  const bumps = new Set();
  if (!firstLoad) for (const e of newEntries) {
    if (e.kind === 'roll') {
      rolled = true;
      const g = e.gains && e.gains[me];
      if (g && sumRes(g)) { toast('You collect ' + RES.filter(k => g[k]).map(k => `${g[k]} ${RES_INFO[k].icon}`).join(' ')); RES.forEach(k => g[k] && bumps.add(k)); }
    }
    if (e.kind === 'steal' && e.secret) {
      if (e.to === me) toast(`You took 1 ${RES_INFO[e.secret].icon} ${RES_INFO[e.secret].name} from ${pname(e.from)}`);
      if (e.from === me) toast(`${pname(e.to)} took your ${RES_INFO[e.secret].icon} ${RES_INFO[e.secret].name}`, true);
    }
    if (e.kind === 'card' && !e.t.startsWith(p.name)) toast(e.t);
    if (e.secretCard && e.pid === me) toast(`You drew: ${DEV_INFO[e.secretCard].name}`);
    if (e.kind === 'bonus') toast(e.t);
  }
  // prompt when it's my move
  const actors = v.phase === 'discard' ? Object.keys(v.discard || {}).map(Number) : [myTurnActor(v)];
  const key = actors.includes(me) && v.phase !== 'over' ? `${v.turn}-${v.phase}-${v.setup && v.setup.idx}` : '';
  if (key && key !== ui.promptKey && !firstLoad && (v.phase === 'roll' || v.phase === 'discard' || v.phase === 'extra' || (v.phase === 'setup' && v.setup.step === 'village'))) { chime(); buzz(80); }
  ui.promptKey = key;

  const [st, sub] = statusText(v);
  const mine = v.current === me;
  const phase = v.phase;
  const afford = k => hasRes(p.res, COST[k]);
  const can = {
    road: canBuildNow && afford('road') && p.roadsLeft > 0 && legalRoads(v, me).length > 0,
    village: canBuildNow && afford('village') && p.villagesLeft > 0 && legalVillages(v, me, false).length > 0,
    town: canBuildNow && afford('town') && p.townsLeft > 0 && legalTowns(v, me).length > 0,
    card: canBuildNow && afford('card') && v.deckCount > 0,
  };
  const playersHtml = v.players.map(q => {
    const off = S.role === 'host' || S.role === 'client' ? (H.lobby && H.lobby.seats[q.id] && H.lobby.seats[q.id].type === 'remote' && !H.lobby.seats[q.id].connected) : false;
    return `<div class="pchip ${q.id === v.current ? 'cur' : ''} ${q.id === me ? 'me' : ''}" style="--pc:${q.color}">
      <div class="n">${esc(q.name)}${q.kind === 'bot' ? ' 🤖' : ''}${off ? ' <span class="off">⚠</span>' : ''}</div>
      <div class="vp">${q.id === me ? q.vpTotal : q.vp}</div>
      <div class="st"><span>🂠${q.resCount}</span><span>📜${q.devCount}</span><span>⚔️${q.knights}</span>${v.longestRoad === q.id ? '<span>🛣️</span>' : ''}${v.largestArmy === q.id ? '<span>🛡️</span>' : ''}</div>
    </div>`;
  }).join('');
  const bottomBtns = [];
  if (phase === 'roll' && mine) bottomBtns.push(`<button class="btn green wide pulse" data-act="roll">🎲 Roll</button>`);
  else if (phase === 'extra' && v.extra.queue[0] === me) bottomBtns.push(`<button class="btn green wide" data-act="endTurn">Pass ▸</button>`);
  else if (phase === 'roadwork' && mine) bottomBtns.push(`<button class="btn alt wide" data-act="endRoadwork">Skip roads</button>`);
  else bottomBtns.push(`<button class="btn wide ${phase === 'main' && mine ? 'gold' : 'alt'}" data-act="endTurn" ${phase === 'main' && mine && !v.offer ? '' : 'disabled'}>End turn ▸</button>`);
  bottomBtns.push(`<button class="btn alt" data-act="openTrade" ${phase === 'main' && mine ? '' : 'disabled'}>⇄<span class="cst">Trade</span></button>`);
  const playable = p.dev.filter(d => d.type !== 'landmark').length;
  bottomBtns.push(`<button class="btn alt" data-act="openCards">📜<span class="cst">Cards ${p.dev.length ? '(' + p.dev.length + ')' : ''}</span></button>`);
  const lastLogs = v.log.slice(-40).map(e => `<div class="${e.kind || ''}">${esc(e.t)}</div>`).join('');
  const dice = v.dice ? `<div class="dice">${dieHtml(v.dice[0], false, rolled)}${dieHtml(v.dice[1], true, rolled)}</div>` : '';
  const netBadge = S.role === 'client' ? (S.netStatus === 'open' ? '🟢' : '🔴') : S.role === 'host' ? (S.netStatus === 'online' ? '🟢' : '🟡') : '';

  // keep board zoom container; re-render svg only
  let wrap = document.getElementById('zoomer');
  if (!wrap || !document.querySelector('.game')) {
    $app.innerHTML = `<div class="game">
      <div class="boardwrap" id="boardwrap"><div class="players" id="players"></div><div id="zoomer" style="transform-origin:0 0"></div>
        <div class="boardbtns"><button class="roundbtn" data-act="zoomIn">＋</button><button class="roundbtn" data-act="zoomOut">－</button><button class="roundbtn" data-act="zoomReset">⤢</button></div>
        <div id="banner"></div></div>
      <div class="side" id="side"></div></div>`;
    wrap = document.getElementById('zoomer');
    setupBoardGestures(document.getElementById('boardwrap'));
  }
  wrap.innerHTML = renderBoard(v, { ...targets, landscape: window.innerWidth > window.innerHeight });
  applyZoom();
  document.getElementById('players').innerHTML = playersHtml;
  const conn = S.role === 'client' && S.netStatus !== 'open' ? `<div class="banner">🔄 Reconnecting to host…</div>` : '';
  document.getElementById('banner').innerHTML = conn;
  document.getElementById('side').innerHTML = `
    <div class="topbar"><button class="btn tiny alt" data-act="menu">☰ Menu</button>${v.phase === 'over' ? `<button class="btn tiny gold" data-act="showResult">Results</button>` : ''}${v.offer ? `<button class="btn tiny gold" data-act="viewOffer">Offer</button>` : ''}<span class="sp"></span><span class="muted">${S.role !== 'solo' && (H.lobby?.code || C.code) ? esc(H.lobby?.code || C.code) + ' ' : ''}${netBadge} · Goal ${v.options.vpToWin}</span></div>
    <div class="status">${dice}<div class="txt">${st}<small>${sub || ''}</small></div></div>
    <div class="hand">${RES.map(k => `<div class="rc ${p.res[k] ? '' : 'zero'} ${bumps.has(k) ? 'bump' : ''}" style="--rc:${RES_INFO[k].color}"><div class="ic">${RES_INFO[k].icon}</div><div class="ct">${p.res[k]}</div><div class="lb">${RES_INFO[k].name}</div></div>`).join('')}</div>
    <div class="actions">
      <button class="btn ${ui.mode === 'road' ? 'on' : ''}" data-act="mode" data-m="road" ${can.road || ui.mode === 'road' ? '' : 'disabled'}>Road<span class="cst">${costHtml(COST.road)}</span></button>
      <button class="btn ${ui.mode === 'village' ? 'on' : ''}" data-act="mode" data-m="village" ${can.village || ui.mode === 'village' ? '' : 'disabled'}>Village<span class="cst">${costHtml(COST.village)}</span></button>
      <button class="btn ${ui.mode === 'town' ? 'on' : ''}" data-act="mode" data-m="town" ${can.town || ui.mode === 'town' ? '' : 'disabled'}>Town<span class="cst">${costHtml(COST.town)}</span></button>
      <button class="btn" data-act="buyCard" ${can.card ? '' : 'disabled'}>Card<span class="cst">${costHtml(COST.card)}</span></button>
      ${bottomBtns.join('')}
    </div>
    <div class="logbox" id="logbox">${lastLogs}</div>`;
  const lb = document.getElementById('logbox'); lb.scrollTop = lb.scrollHeight;
}

// ---------------- board gestures ----------------
function applyZoom() {
  const z = S.ui.zoom, el = document.getElementById('zoomer');
  if (el) el.style.transform = `translate(${z.x}px, ${z.y}px) scale(${z.k})`;
}
function clampZoom() {
  const z = S.ui.zoom, wrap = document.getElementById('zoomer');
  z.k = Math.max(1, Math.min(3.5, z.k));
  if (!wrap) return;
  const w = wrap.clientWidth, h = wrap.clientHeight;
  z.x = Math.min(0, Math.max(w - w * z.k, z.x));
  z.y = Math.min(0, Math.max(h - h * z.k, z.y));
}
function zoomAt(cx, cy, f) {
  const z = S.ui.zoom;
  const nk = Math.max(1, Math.min(3.5, z.k * f));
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
      const nk = Math.max(1, Math.min(3.5, pinch.k * d / pinch.d));
      const z = S.ui.zoom;
      z.x = pinch.cx - (pinch.cx - pinch.zx) * (nk / pinch.k); z.y = pinch.cy - (pinch.cy - pinch.zy) * (nk / pinch.k); z.k = nk;
      clampZoom(); applyZoom();
    } else if (pts.size === 1 && start) {
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.abs(dx) + Math.abs(dy) > 10) moved = true;
      if (moved && S.ui.zoom.k > 1) { S.ui.zoom.x = start.zx + dx; S.ui.zoom.y = start.zy + dy; clampZoom(); applyZoom(); }
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 0) {
      if (!moved && start) {
        const now = Date.now();
        const target = document.elementFromPoint(e.clientX, e.clientY);
        const hit = target && target.closest('[data-v],[data-e],[data-h]');
        if (hit) boardTap(hit);
        else if (now - lastTap < 300) { S.ui.zoom = { k: 1, x: 0, y: 0 }; applyZoom(); }
        lastTap = now;
      }
      start = null;
    }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', e => { pts.delete(e.pointerId); if (!pts.size) { start = null; pinch = null; } });
  el.addEventListener('wheel', e => { e.preventDefault(); const r = zoomOrigin(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
}
function boardTap(el) {
  const v = S.view, me = S.me;
  if (!v) return;
  if (el.dataset.v !== undefined) {
    const vid = +el.dataset.v;
    if (v.phase === 'setup') return send({ type: 'placeVillage', vertex: vid });
    if (S.ui.mode === 'village') { S.ui.mode = null; return send({ type: 'build', what: 'village', at: vid }); }
    if (S.ui.mode === 'town') { S.ui.mode = null; return send({ type: 'build', what: 'town', at: vid }); }
  } else if (el.dataset.e !== undefined) {
    const eid = +el.dataset.e;
    if (v.phase === 'setup' || v.phase === 'roadwork') return send({ type: 'placeRoad', edge: eid });
    if (S.ui.mode === 'road') { S.ui.mode = null; return send({ type: 'build', what: 'road', at: eid }); }
  } else if (el.dataset.h !== undefined) {
    if (v.phase !== 'bandit' || v.current !== me) return;
    const hid = +el.dataset.h;
    const t = computeTargets(v);
    if (!t.hexTargets || !t.hexTargets.has(hid)) return toast('The bandit can\'t go there', true);
    const targets = [...new Set(v.board.hexes[hid].vertices.map(x => v.buildings[x]).filter(b => b && b.owner !== me && v.players[b.owner].resCount > 0).map(b => b.owner))];
    if (targets.length > 1) { S.ui.modal = 'steal'; S.ui.md = { hex: hid, targets }; return renderModal(); }
    send({ type: 'moveBandit', hex: hid, target: targets[0] });
  }
}

// ---------------- modals ----------------
function forcedModal(v) {
  if (!v || S.screen !== 'game') return null;
  if (v.phase === 'over') return S.ui.overHidden ? null : 'over';
  if (v.phase === 'discard' && v.discard && S.me in v.discard) return 'discard';
  const o = v.offer;
  if (o && o.from !== S.me && (!o.to || o.to.includes(S.me)) && !(S.me in o.responses) && S.ui.dismissedOffer !== o.id) return 'incoming';
  if (o && o.from === S.me && S.ui.dismissedOffer !== o.id) return 'myOffer';
  return null;
}
function renderModal() {
  const v = S.view;
  const forced = forcedModal(v);
  let m = forced && !['steal', 'menu', 'rules'].includes(S.ui.modal) ? forced : S.ui.modal;
  if (m === 'viewOffer') m = v && v.offer ? (v.offer.from === S.me ? 'myOffer' : 'viewOffer') : null;
  if (!m) { $modal.className = 'hidden'; $modal.innerHTML = ''; return; }
  $modal.className = '';
  const fn = MODALS[m];
  if (!fn) { S.ui.modal = null; $modal.className = 'hidden'; return; }
  // keep transient modal inputs
  $modal.innerHTML = `<div class="card">${fn(v)}</div>`;
}
function stepper(k, val, max, act, extra = '') {
  return `<div class="stepper"><div class="ic">${RES_INFO[k].icon}</div><div class="v">${val}</div>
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
    const canPay = hasRes(p.res, o.get);
    return `<h3>${esc(v.players[o.from].name)} wants to trade</h3>
      <div class="offerline">They give: ${resList(o.give)}</div>
      <div class="offerline">You give: ${resList(o.get)}</div>
      <div class="row"><button class="btn green" data-act="respond" data-a="1" ${canPay ? '' : 'disabled'}>Accept</button><button class="btn" data-act="respond" data-a="0">Decline</button>${canPay ? '' : '<span class="muted">You don\'t have the cards.</span>'}</div>`;
  },
  viewOffer(v) {
    const o = v.offer;
    return `<h3>${esc(v.players[o.from].name)}'s offer</h3><div class="offerline">Gives: ${resList(o.give)}</div><div class="offerline">Wants: ${resList(o.get)}</div>
      ${Object.entries(o.responses).map(([pid, r]) => `<div>${pname(+pid)}: ${r === 'yes' ? '✅ accepted' : '❌ declined'}</div>`).join('')}
      <button class="btn alt small" data-act="closeModal">Close</button>`;
  },
  myOffer(v) {
    const o = v.offer;
    const others = v.players.filter(q => q.id !== S.me && (!o.to || o.to.includes(q.id)));
    return `<h3>Your offer</h3><div class="offerline">You give: ${resList(o.give)} · You get: ${resList(o.get)}</div>
      ${others.map(q => { const r = o.responses[q.id]; return `<div class="resp"><span class="sw" style="display:inline-block;width:16px;height:16px;border-radius:50%;background:${q.color}"></span><span class="grow">${esc(q.name)}</span>${r === 'yes' ? `<button class="btn green small" data-act="confirmTrade" data-w="${q.id}">Trade with ${esc(q.name)}</button>` : r === 'no' ? '<span>❌ declined</span>' : '<span class="muted">thinking…</span>'}</div>`; }).join('')}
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
      return `${tabs}<div class="muted">Give</div><div class="pickgrid">${RES.map(k => `<button class="pick ${md.bgive === k ? 'on' : ''}" style="--rc:${RES_INFO[k].color}" data-act="bgive" data-k="${k}" ${p.res[k] >= ratios[k] ? '' : 'disabled'}><span class="ic">${RES_INFO[k].icon}</span>${ratios[k]}:1 (${p.res[k]})</button>`).join('')}</div>
        <div class="muted" style="margin-top:6px">Get 1</div><div class="pickgrid">${RES.map(k => `<button class="pick ${md.bget === k ? 'on' : ''}" style="--rc:${RES_INFO[k].color}" data-act="bget" data-k="${k}" ${md.bgive === k || v.bank[k] < 1 ? 'disabled' : ''}><span class="ic">${RES_INFO[k].icon}</span>${RES_INFO[k].name}</button>`).join('')}</div>
        <div class="row" style="margin-top:10px"><button class="btn green" data-act="bankGo" ${md.bgive && md.bget && md.bgive !== md.bget && p.res[md.bgive] >= ratios[md.bgive] ? '' : 'disabled'}>Trade</button><span class="grow"></span><button class="btn alt small" data-act="closeModal">Done</button></div>`;
    }
    const others = v.players.filter(q => q.id !== S.me);
    return `${tabs}<div class="muted">You give</div><div class="stepgrid">${RES.map(k => stepper(k, md.give[k] || 0, p.res[k], 'giveStep', `<div class="have">have ${p.res[k]}</div>`)).join('')}</div>
      <div class="muted" style="margin-top:6px">You want</div><div class="stepgrid">${RES.map(k => stepper(k, md.get[k] || 0, 9, 'getStep')).join('')}</div>
      <div class="row" style="margin-top:10px"><button class="btn green" data-act="offerGo" ${sumRes(md.give) && sumRes(md.get) ? '' : 'disabled'}>Offer to ${others.length > 1 ? 'everyone' : esc(others[0].name)}</button><span class="grow"></span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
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
        <div class="pickgrid">${RES.map(k => `<button class="pick ${sel.includes(k) ? 'on' : ''}" style="--rc:${RES_INFO[k].color}" data-act="cardPick" data-k="${k}"><span class="ic">${RES_INFO[k].icon}</span>${RES_INFO[k].name}${sel.filter(x => x === k).length > 1 ? ' ×2' : ''}</button>`).join('')}</div>
        <div class="row" style="margin-top:10px"><button class="btn green" data-act="cardGo" ${sel.length === need ? '' : 'disabled'}>Play</button><button class="btn alt small" data-act="cardBack">Back</button></div>`;
    }
    const groups = {};
    p.dev.forEach(d => { groups[d.type] = groups[d.type] || { n: 0, ready: 0 }; groups[d.type].n++; if (d.turn < v.turn) groups[d.type].ready++; });
    const canPlayPhase = mine && !v.devPlayed && (v.phase === 'main' || v.phase === 'roll');
    const list = Object.entries(groups).map(([t, g]) => {
      const okPhase = canPlayPhase && t !== 'landmark' && (t === 'militia' || v.phase === 'main') && g.ready > 0;
      return `<div class="dev"><div class="art">${icon[t]}</div><div class="d"><b>${DEV_INFO[t].name} ×${g.n}</b>${DEV_INFO[t].desc}${g.ready < g.n && t !== 'landmark' ? ' <i>(new cards can be played next turn)</i>' : ''}</div>
        ${t !== 'landmark' ? `<button class="btn small" data-act="playCard" data-c="${t}" ${okPhase ? '' : 'disabled'}>Play</button>` : ''}</div>`;
    }).join('');
    return `<h3>Fortune cards</h3>${list || '<p class="muted">No cards yet. Buy one for 🐑🌾🪨.</p>'}
      ${v.devPlayed && mine ? '<p class="muted">You already played a card this turn.</p>' : ''}
      <div class="row" style="margin-top:8px"><span class="muted grow">${v.deckCount} left in the deck</span><button class="btn alt small" data-act="closeModal">Close</button></div>`;
  },
  menu(v) {
    const code = S.role === 'host' ? H.lobby.code : S.role === 'client' ? C.code : null;
    return `<h3>Menu</h3>
      ${code ? `<p>Game code: <b style="font-size:22px;letter-spacing:4px">${esc(code)}</b></p>` : ''}
      <div class="row" style="margin-bottom:8px"><span class="grow">Sound</span><div class="seg"><button class="${S.settings.sound ? 'on' : ''}" data-act="sound" data-v="1">On</button><button class="${!S.settings.sound ? 'on' : ''}" data-act="sound" data-v="0">Off</button></div></div>
      ${S.role !== 'client' ? `<div class="row" style="margin-bottom:8px"><span class="grow">Computer speed</span><div class="seg"><button class="${S.settings.botSpeed === 'normal' ? 'on' : ''}" data-act="botSpeed" data-v="normal">Normal</button><button class="${S.settings.botSpeed === 'fast' ? 'on' : ''}" data-act="botSpeed" data-v="fast">Fast</button></div></div>` : ''}
      <div class="row" style="margin-bottom:8px"><span class="grow">Bank</span>${RES.map(k => `${RES_INFO[k].icon}${v.bank[k]}`).join(' ')}</div>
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
  menu: () => { S.ui.modal = 'menu'; S.ui.md = {}; renderModal(); },
  viewOffer: () => { S.ui.modal = 'viewOffer'; S.ui.dismissedOffer = null; renderModal(); },
  showResult: () => { S.ui.overHidden = false; renderModal(); },
  closeModal: () => {
    const fm = forcedModal(S.view);
    if (S.view && S.view.offer && (fm === 'incoming' || fm === 'myOffer')) S.ui.dismissedOffer = S.view.offer.id;
    if (fm === 'over') S.ui.overHidden = true;
    S.ui.modal = null; S.ui.md = {}; renderModal();
  },
  zoomIn: () => { const w = document.getElementById('zoomer'); zoomAt(w.clientWidth / 2, w.clientHeight / 2, 1.3); },
  zoomOut: () => { const w = document.getElementById('zoomer'); zoomAt(w.clientWidth / 2, w.clientHeight / 2, 1 / 1.3); },
  zoomReset: () => { S.ui.zoom = { k: 1, x: 0, y: 0 }; applyZoom(); },
  discStep: el => { const k = el.dataset.k, d = +el.dataset.d, sel = S.ui.md.discard; const have = S.view.players[S.me].res[k]; sel[k] = Math.max(0, Math.min(have, sel[k] + d)); renderModal(); },
  discardGo: () => { const res = S.ui.md.discard; S.ui.md = {}; send({ type: 'discard', res }); },
  stealGo: el => { const { hex } = S.ui.md; S.ui.modal = null; S.ui.md = {}; send({ type: 'moveBandit', hex, target: +el.dataset.t }); },
  respond: el => send({ type: 'respondTrade', id: S.view.offer.id, accept: el.dataset.a === '1' }),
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
  sound: el => { S.settings.sound = el.dataset.v === '1'; LS.set('sound', S.settings.sound); renderModal(); },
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
document.addEventListener('keydown', e => { if (e.key === 'Enter' && S.screen === 'join') ACT.join(); });

// ---------------- boot ----------------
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
