// SVG board renderer.
import { PIPS, RES_INFO } from './board.js';

const S = 100; // unit scale
const TERR = {
  forest:    { base: '#2e6a2e', light: '#4b9140' },
  hills:     { base: '#b0552c', light: '#d57a45' },
  pasture:   { base: '#7fbb48', light: '#a9d86b' },
  fields:    { base: '#d9a822', light: '#f2d05a' },
  mountains: { base: '#737985', light: '#a3a9b3' },
  desert:    { base: '#d6bf84', light: '#efe0b2' },
  gold:      { base: '#b8860b', light: '#ffd95e' },
  sea:       { base: '#2a6da6', light: '#3c85bf' },
  fog:       { base: '#9aa3ab', light: '#e4e8ec' },
};
const ICON = { forest: '🌲', hills: '🧱', pasture: '🐑', fields: '🌾', mountains: '⛰️', gold: '💰' };

let FLAT = false;
export function hexPoints(x, y, r = S) {
  const pts = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 180) * (60 * k - (FLAT ? 0 : 90));
    pts.push(`${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

// filters use user-space regions so perfectly straight (zero-width) pieces still render
const FR = 'filterUnits="userSpaceOnUse" x="-5000" y="-5000" width="10000" height="10000"';
function defs() {
  return `<defs>
  ${Object.entries(TERR).map(([k, c]) => `<radialGradient id="g-${k}" cx="45%" cy="35%" r="75%"><stop offset="0" stop-color="${c.light}"/><stop offset="1" stop-color="${c.base}"/></radialGradient>`).join('')}
  <pattern id="p-forest" width="52" height="48" patternUnits="userSpaceOnUse">
    <g><path d="M13 2 L25 22 L1 22 Z" fill="#1b4a1f"/><path d="M13 9 L27 32 L-1 32 Z" fill="#205a26"/><rect x="11" y="32" width="4" height="6" fill="#5a3a1c"/></g>
    <g transform="translate(26 22)"><path d="M13 2 L25 22 L1 22 Z" fill="#1d5122"/><path d="M13 9 L27 32 L-1 32 Z" fill="#256b2c"/><rect x="11" y="32" width="4" height="6" fill="#5a3a1c"/></g>
  </pattern>
  <pattern id="p-hills" width="40" height="24" patternUnits="userSpaceOnUse">
    <rect x="1" y="1" width="18" height="10" rx="1.5" fill="#9a4423" stroke="#6e2c14" stroke-width="1.2"/>
    <rect x="21" y="1" width="18" height="10" rx="1.5" fill="#a84c28" stroke="#6e2c14" stroke-width="1.2"/>
    <rect x="-9" y="13" width="18" height="10" rx="1.5" fill="#a84c28" stroke="#6e2c14" stroke-width="1.2"/>
    <rect x="11" y="13" width="18" height="10" rx="1.5" fill="#9a4423" stroke="#6e2c14" stroke-width="1.2"/>
    <rect x="31" y="13" width="18" height="10" rx="1.5" fill="#a84c28" stroke="#6e2c14" stroke-width="1.2"/>
  </pattern>
  <pattern id="p-pasture" width="50" height="44" patternUnits="userSpaceOnUse">
    <g transform="translate(6 8)"><ellipse cx="9" cy="7" rx="9.5" ry="6.5" fill="#fbf8ef" stroke="#c9c2a8" stroke-width="1"/><circle cx="18.5" cy="5" r="3.4" fill="#333"/><rect x="3" y="11" width="2" height="5" fill="#333"/><rect x="13" y="11" width="2" height="5" fill="#333"/></g>
    <g transform="translate(27 28)"><ellipse cx="7" cy="5" rx="7.5" ry="5" fill="#f4f0e2" stroke="#c9c2a8" stroke-width="1"/><circle cx="14.5" cy="3.5" r="2.7" fill="#333"/></g>
  </pattern>
  <pattern id="p-fields" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(-25)">
    <rect width="26" height="13" fill="rgba(160,110,10,.22)"/>
    <path d="M3 20 l3 -6 l3 6 M15 20 l3 -6 l3 6" stroke="#9a6f0c" stroke-width="1.8" fill="none"/>
  </pattern>
  <pattern id="p-mountains" width="64" height="48" patternUnits="userSpaceOnUse">
    <path d="M0 44 L20 8 L40 44 Z" fill="#555b64"/><path d="M20 8 L13 20 L18 18 L21 22 L27 19 Z" fill="#f4f4f4"/>
    <path d="M28 46 L47 17 L66 46 Z" fill="#636973"/><path d="M47 17 L41 26 L46 24 L49 27 L53 25 Z" fill="#ececec"/>
  </pattern>
  <pattern id="p-desert" width="56" height="28" patternUnits="userSpaceOnUse">
    <path d="M0 20 q14 -11 28 0 t28 0" fill="none" stroke="#bd9b53" stroke-width="2.2"/>
    <path d="M10 8 q9 -6 18 0" fill="none" stroke="#c8a964" stroke-width="1.6"/>
  </pattern>
  <pattern id="p-gold" width="40" height="34" patternUnits="userSpaceOnUse">
    <path d="M6 22 l6 -8 l7 3 l3 8 l-9 3 Z" fill="#ffe27a" stroke="#8a6400" stroke-width="1.5"/>
    <path d="M25 8 l5 -5 l6 3 l-1 6 l-7 1 Z" fill="#fff0a8" stroke="#8a6400" stroke-width="1.2"/>
    <circle cx="30" cy="26" r="2" fill="#fff8d0"/>
  </pattern>
  <pattern id="p-sea" width="80" height="36" patternUnits="userSpaceOnUse"><path d="M0 18 q20 -9 40 0 t40 0" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="2.5"/></pattern>
  <pattern id="p-fog" width="70" height="50" patternUnits="userSpaceOnUse">
    <ellipse cx="20" cy="18" rx="18" ry="9" fill="rgba(255,255,255,.55)"/><ellipse cx="52" cy="38" rx="20" ry="9" fill="rgba(255,255,255,.45)"/>
  </pattern>
  <filter id="f-shadow" ${FR}><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-opacity=".5"/></filter>
  <filter id="f-soft" ${FR}><feDropShadow dx="0" dy="2" stdDeviation="1.5" flood-opacity=".5"/></filter>
</defs>`;
}

export function boardBounds(board) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const h of board.hexes) { minX = Math.min(minX, h.x); maxX = Math.max(maxX, h.x); minY = Math.min(minY, h.y); maxY = Math.max(maxY, h.y); }
  const pad = board.voyages ? 1.05 : 1.9;
  return { x: (minX - pad) * S, y: (minY - pad) * S, w: (maxX - minX + pad * 2) * S, h: (maxY - minY + pad * 2) * S };
}

function village(x, y, color, cls = '') {
  const s = 19;
  return `<g class="${cls}" style="transform-origin:${x}px ${y}px"><g transform="translate(${x} ${y})" filter="url(#f-shadow)">
    <path d="M${-s} ${s * .75} L${-s} ${-s * .15} L0 ${-s} L${s} ${-s * .15} L${s} ${s * .75} Z" fill="${color}" stroke="#1a0f06" stroke-width="3" stroke-linejoin="round"/>
    <path d="M${-s} ${-s * .15} L0 ${-s} L${s} ${-s * .15}" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2.5"/>
  </g></g>`;
}
function town(x, y, color, cls = '') {
  return `<g class="${cls}" style="transform-origin:${x}px ${y}px"><g transform="translate(${x} ${y}) scale(1.25)" filter="url(#f-shadow)">
    <path d="M-22 16 L-22 -4 L-6 -4 L-6 -12 L5 -22 L16 -12 L16 -4 L22 -4 L22 16 Z" fill="${color}" stroke="#1a0f06" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M-6 -10 L5 -20 L16 -10" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2"/>
    <rect x="-16" y="5" width="6" height="7" fill="rgba(0,0,0,.35)"/><rect x="4" y="5" width="6" height="7" fill="rgba(0,0,0,.35)"/>
  </g></g>`;
}
function ship(x, y, ang, color, cls = '') {
  return `<g class="${cls}" style="transform-origin:${x}px ${y}px"><g transform="translate(${x} ${y}) rotate(${ang})" filter="url(#f-shadow)">
    <path d="M-24 2 L24 2 L16 13 L-16 13 Z" fill="#6b4423" stroke="#1a0f06" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M-2 0 L-2 -26 L18 -4 Z" fill="${color}" stroke="#1a0f06" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M-4 0 L-4 -22 L-20 -3 Z" fill="${color}" stroke="#1a0f06" stroke-width="2" stroke-linejoin="round" opacity=".85"/>
  </g></g>`;
}
function banditSvg(x, y) {
  return `<g transform="translate(${x} ${y})" filter="url(#f-shadow)" pointer-events="none">
    <path d="M-15 27 Q-17 3 -8 -6 L8 -6 Q17 3 15 27 Z" fill="#262424" stroke="#000" stroke-width="1.8"/>
    <circle cx="0" cy="-14" r="10.5" fill="#262424" stroke="#000" stroke-width="1.8"/>
    <path d="M-8 -15 h16" stroke="#c8352b" stroke-width="3.5"/>
  </g>`;
}
function raiderSvg(x, y) {
  return `<g transform="translate(${x} ${y})" filter="url(#f-shadow)" pointer-events="none">
    <path d="M-30 4 L30 4 L20 18 L-20 18 Z" fill="#2a2120" stroke="#000" stroke-width="2.5"/>
    <path d="M-2 2 L-2 -34 L24 -6 Z" fill="#1d1d1d" stroke="#000" stroke-width="2"/>
    <path d="M-4 2 L-4 -28 L-24 -4 Z" fill="#5a1414" stroke="#000" stroke-width="2"/>
    <circle cx="8" cy="-14" r="4" fill="#e8e0d0"/><path d="M4 -8 l8 0" stroke="#e8e0d0" stroke-width="2"/>
  </g>`;
}

// Tall boards are turned sideways so they fill a landscape screen.
let rotCache = { src: null, out: null };
function rotated(board) {
  if (rotCache.src === board) return rotCache.out;
  const m = o => ({ ...o, x: o.y, y: -o.x });
  const out = { ...board, hexes: board.hexes.map(m), vertices: board.vertices.map(m), harbors: board.harbors.map(m) };
  rotCache = { src: board, out };
  return out;
}
const isLandT = t => t && t !== 'sea' && t !== 'fog';

export function renderBoard(view, ui) {
  const tall = view.board.mapType === 'extended' && !view.board.voyages && ui.landscape;
  FLAT = tall;
  const b = tall ? rotated(view.board) : view.board;
  const bb = boardBounds(b);
  const colorOf = pid => view.players[pid].color;
  const fresh = ui.fresh || { v: new Set(), e: new Set(), h: new Set() };
  const pend = ui.pending;
  let out = `<svg class="board" viewBox="${bb.x} ${bb.y} ${bb.w} ${bb.h}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${defs()}<g>`;
  const land = b.hexes.filter(h => isLandT(h.terrain) || h.terrain === 'fog');
  for (const h of land) out += `<polygon points="${hexPoints(h.x * S, h.y * S, S * 1.1)}" fill="#e6d197" stroke="#d2b977" stroke-width="2"/>`;
  // harbors
  for (const hb of b.harbors) {
    const e = b.edges[hb.edge];
    const hx = hb.x * S, hy = hb.y * S;
    for (const vid of e.v) {
      const v = b.vertices[vid];
      out += `<line x1="${hx}" y1="${hy}" x2="${v.x * S}" y2="${v.y * S}" stroke="#6b4423" stroke-width="8" stroke-linecap="round"/>`;
      out += `<line x1="${hx}" y1="${hy}" x2="${v.x * S}" y2="${v.y * S}" stroke="#b07a3e" stroke-width="4" stroke-linecap="round" stroke-dasharray="6 4"/>`;
    }
    const any = hb.type === 'any';
    const col = any ? '#f6ebcf' : RES_INFO[hb.type].color;
    out += `<g filter="url(#f-soft)"><circle cx="${hx}" cy="${hy}" r="30" fill="${col}" stroke="#4a2e16" stroke-width="3.5"/>`;
    if (any) out += `<text x="${hx}" y="${hy + 8}" text-anchor="middle" font-size="23" font-weight="900" font-family="Georgia,serif" fill="#3a2612">3:1</text>`;
    else out += `<text x="${hx}" y="${hy + 1}" text-anchor="middle" font-size="25">${RES_INFO[hb.type].icon}</text><text x="${hx}" y="${hy + 21}" text-anchor="middle" font-size="15" font-weight="900" font-family="Georgia,serif" fill="#fff" stroke="#2a1608" stroke-width="3" paint-order="stroke">2:1</text>`;
    out += `</g>`;
  }
  // tiles
  for (const h of b.hexes) {
    const x = h.x * S, y = h.y * S;
    const sel = ui.hexTargets && ui.hexTargets.has(h.id);
    const t = h.terrain;
    const hot = ui.hotHexes && ui.hotHexes.has(h.id);
    out += `<g data-h="${h.id}" class="${fresh.h.has(h.id) ? 'reveal' : ''}" style="transform-origin:${x}px ${y}px">`;
    if (t === 'sea') {
      out += `<polygon points="${hexPoints(x, y, S * 0.985)}" fill="url(#g-sea)" stroke="rgba(255,255,255,.2)" stroke-width="2"/>`;
      out += `<polygon points="${hexPoints(x, y, S * 0.95)}" fill="url(#p-sea)" pointer-events="none"/>`;
    } else {
      out += `<polygon points="${hexPoints(x, y, S * 0.985)}" fill="url(#g-${t})" stroke="#2e2010" stroke-width="3"/>`;
      out += `<polygon points="${hexPoints(x, y, S * 0.93)}" fill="url(#p-${t})" opacity=".85" pointer-events="none"/>`;
      out += `<polygon points="${hexPoints(x, y, S * 0.9)}" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="3" pointer-events="none"/>`;
    }
    if (hot) out += `<polygon class="hotglow" points="${hexPoints(x, y, S * 0.9)}" fill="rgba(255,240,150,.35)" stroke="#ffe066" stroke-width="7" pointer-events="none"/>`;
    if (t === 'fog') out += `<text x="${x}" y="${y + 14}" text-anchor="middle" font-size="42" font-weight="900" font-family="Georgia,serif" fill="rgba(70,80,90,.65)" pointer-events="none">?</text>`;
    if (h.token) {
      const red = h.token === 6 || h.token === 8;
      out += `<g filter="url(#f-soft)" pointer-events="none"><circle cx="${x}" cy="${y + 4}" r="32" fill="${hot ? '#fff3b0' : '#f7ecd0'}" stroke="${hot ? '#f0b020' : '#6b4f2a'}" stroke-width="${hot ? 6 : 3}"/>`;
      out += `<text x="${x}" y="${y + 15}" text-anchor="middle" font-size="${red ? 33 : 30}" font-weight="900" font-family="Georgia,serif" fill="${red ? '#c1271d' : '#1f1408'}">${h.token}</text>`;
      const p = PIPS(h.token);
      for (let i = 0; i < p; i++) out += `<circle cx="${x + (i - (p - 1) / 2) * 6.5}" cy="${y + 26}" r="2.5" fill="${red ? '#c1271d' : '#1f1408'}"/>`;
      out += `</g>`;
      if (ICON[t]) out += `<text x="${x}" y="${y - 40}" text-anchor="middle" font-size="22" pointer-events="none">${ICON[t]}</text>`;
    } else if (t === 'desert') out += `<text x="${x}" y="${y + 8}" text-anchor="middle" font-size="17" font-weight="700" font-family="Georgia,serif" fill="rgba(90,60,20,.55)" pointer-events="none">Dunes</text>`;
    if (sel) out += `<polygon class="hexsel" points="${hexPoints(x, y, S * 0.88)}" fill="rgba(255,230,120,.22)" stroke="#ffe066" stroke-width="8" pointer-events="none"/>`;
    out += `</g>`;
  }
  // roads and ships
  const seg = (eid, f = 0.15) => {
    const e = b.edges[eid];
    const a = b.vertices[e.v[0]], c = b.vertices[e.v[1]];
    return { x1: a.x * S + (c.x - a.x) * S * f, y1: a.y * S + (c.y - a.y) * S * f, x2: a.x * S + (c.x - a.x) * S * (1 - f), y2: a.y * S + (c.y - a.y) * S * (1 - f), mx: (a.x + c.x) / 2 * S, my: (a.y + c.y) / 2 * S, ang: Math.atan2(c.y - a.y, c.x - a.x) * 180 / Math.PI };
  };
  const roadSvg = (eid, color, cls = '') => {
    const s = seg(eid);
    return `<g class="${cls}" style="transform-origin:${s.mx}px ${s.my}px"><g filter="url(#f-soft)"><line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="#1a0f06" stroke-width="17" stroke-linecap="round"/>
      <line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${color}" stroke-width="11" stroke-linecap="round"/></g></g>`;
  };
  const shipSvg = (eid, color, cls = '') => {
    const s = seg(eid);
    let ang = s.ang; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
    return ship(s.mx, s.my, ang, color, cls);
  };
  for (const [eid, owner] of Object.entries(view.roads)) out += roadSvg(eid, colorOf(owner), fresh.e.has(+eid) ? 'pop' : '');
  for (const [eid, owner] of Object.entries(view.ships || {})) out += shipSvg(eid, colorOf(owner), fresh.e.has(+eid) ? 'pop' : '');
  if (pend && (pend.kind === 'road' || pend.kind === 'ship')) out += `<g opacity=".7" class="ghost">${pend.kind === 'ship' ? shipSvg(pend.id, ui.myColor) : roadSvg(pend.id, ui.myColor)}</g>`;
  const targetDots = (list, kind) => {
    for (const eid of list) {
      if (pend && pend.id === eid && pend.kind === kind) continue;
      const s = seg(eid, 0.2);
      out += `<line class="spot" x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${kind === 'ship' ? '#bfe9ff' : '#fff6c2'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="4 8" pointer-events="none"/>`;
      out += `<circle data-e="${eid}" data-k="${kind}" cx="${s.mx}" cy="${s.my}" r="30" fill="transparent"/>`;
      out += `<circle cx="${s.mx}" cy="${s.my}" r="10" fill="${kind === 'ship' ? '#8fd6ff' : '#ffe066'}" stroke="#4a2e16" stroke-width="2.5" class="spot" pointer-events="none"/>`;
    }
  };
  if (ui.edgeTargets) targetDots(ui.edgeTargets, 'road');
  if (ui.shipTargets) targetDots(ui.shipTargets, 'ship');
  // buildings
  for (const [vid, bd] of Object.entries(view.buildings)) {
    const v = b.vertices[vid];
    if (pend && pend.kind === 'town' && pend.id === +vid) continue;
    const cls = fresh.v.has(+vid) ? 'pop' : '';
    out += bd.type === 'town' ? town(v.x * S, v.y * S, colorOf(bd.owner), cls) : village(v.x * S, v.y * S, colorOf(bd.owner), cls);
  }
  if (pend && (pend.kind === 'village' || pend.kind === 'town')) {
    const v = b.vertices[pend.id];
    out += `<g opacity=".75" class="ghost">${pend.kind === 'town' ? town(v.x * S, v.y * S, ui.myColor) : village(v.x * S, v.y * S, ui.myColor)}</g>`;
  }
  if (ui.vertexTargets) for (const vid of ui.vertexTargets) {
    if (pend && pend.id === vid && (pend.kind === 'village' || pend.kind === 'town')) continue;
    const v = b.vertices[vid];
    out += `<circle data-v="${vid}" cx="${v.x * S}" cy="${v.y * S}" r="34" fill="transparent"/>`;
    out += `<circle class="spot" cx="${v.x * S}" cy="${v.y * S}" r="14" fill="rgba(255,230,100,.9)" stroke="#4a2e16" stroke-width="3" pointer-events="none"/>`;
  }
  // bandit, raider, and a ghost of where you're moving them
  const bh = b.hexes[view.bandit];
  out += banditSvg(bh.x * S + 46, bh.y * S - 22);
  if (view.raider !== null && view.raider !== undefined) { const rh = b.hexes[view.raider]; out += raiderSvg(rh.x * S, rh.y * S + 6); }
  if (pend && pend.kind === 'bandit') {
    const h = b.hexes[pend.id];
    out += `<polygon points="${hexPoints(h.x * S, h.y * S, S * 0.88)}" fill="rgba(0,0,0,.18)" stroke="#fff" stroke-width="8" pointer-events="none"/>`;
    out += `<g opacity=".75">${h.terrain === 'sea' ? raiderSvg(h.x * S, h.y * S + 6) : banditSvg(h.x * S + 46, h.y * S - 22)}</g>`;
  }
  out += `</g></svg>`;
  return out;
}

// Screen position of a hex, a corner or an edge (for flying animations).
export function hexCenterOnScreen(hexId) {
  const g = document.querySelector(`#zoomer g[data-h="${hexId}"] polygon`);
  if (!g) return null;
  const r = g.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
