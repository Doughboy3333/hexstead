// SVG board renderer.
import { PIPS, RES_INFO } from './board.js';

const S = 100; // unit scale
const TERR = {
  forest:    { base: '#2f6b2f', light: '#4a8c3f' },
  hills:     { base: '#b4582f', light: '#cf7543' },
  pasture:   { base: '#86bf4f', light: '#a5d468' },
  fields:    { base: '#dcae2c', light: '#efcc55' },
  mountains: { base: '#7c818a', light: '#9aa0a8' },
  desert:    { base: '#dcc58b', light: '#ecdcab' },
};

let FLAT = false;
export function hexPoints(x, y, r = S) {
  const pts = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 180) * (60 * k - (FLAT ? 0 : 90));
    pts.push(`${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

function defs() {
  return `<defs>
  <radialGradient id="g-sea" cx="50%" cy="50%" r="65%"><stop offset="0" stop-color="#3a86c0"/><stop offset="1" stop-color="#1f5687"/></radialGradient>
  <pattern id="p-waves" width="60" height="30" patternUnits="userSpaceOnUse"><path d="M0 15 q15 -8 30 0 t30 0" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="2"/></pattern>
  ${Object.entries(TERR).map(([k, c]) => `<radialGradient id="g-${k}" cx="45%" cy="38%" r="70%"><stop offset="0" stop-color="${c.light}"/><stop offset="1" stop-color="${c.base}"/></radialGradient>`).join('')}
  <pattern id="p-forest" width="46" height="44" patternUnits="userSpaceOnUse">
    <g><path d="M12 4 L22 22 L2 22 Z" fill="#1f4f22"/><path d="M12 10 L24 30 L0 30 Z" fill="#22592a"/><rect x="10" y="30" width="4" height="6" fill="#5a3a1c"/></g>
    <g transform="translate(23 20)"><path d="M12 4 L22 22 L2 22 Z" fill="#1d4a20"/><path d="M12 10 L24 30 L0 30 Z" fill="#265f2c"/><rect x="10" y="30" width="4" height="6" fill="#5a3a1c"/></g>
  </pattern>
  <pattern id="p-hills" width="36" height="22" patternUnits="userSpaceOnUse">
    <rect x="1" y="1" width="16" height="9" rx="1.5" fill="#9a4423" stroke="#7a3218" stroke-width="1"/>
    <rect x="19" y="1" width="16" height="9" rx="1.5" fill="#a84c28" stroke="#7a3218" stroke-width="1"/>
    <rect x="-8" y="12" width="16" height="9" rx="1.5" fill="#a84c28" stroke="#7a3218" stroke-width="1"/>
    <rect x="10" y="12" width="16" height="9" rx="1.5" fill="#9a4423" stroke="#7a3218" stroke-width="1"/>
    <rect x="28" y="12" width="16" height="9" rx="1.5" fill="#a84c28" stroke="#7a3218" stroke-width="1"/>
  </pattern>
  <pattern id="p-pasture" width="44" height="40" patternUnits="userSpaceOnUse">
    <g transform="translate(6 8)"><ellipse cx="9" cy="7" rx="9" ry="6" fill="#fbf8ef"/><circle cx="18" cy="5" r="3.2" fill="#3b3b3b"/><rect x="3" y="11" width="2" height="4" fill="#3b3b3b"/><rect x="13" y="11" width="2" height="4" fill="#3b3b3b"/></g>
    <g transform="translate(24 26)"><ellipse cx="7" cy="5" rx="7" ry="4.6" fill="#f4f0e2"/><circle cx="14" cy="3.5" r="2.6" fill="#3b3b3b"/></g>
    <path d="M30 8 l2 -5 l2 5 M2 32 l2 -5 l2 5" stroke="#5e9a35" stroke-width="1.5" fill="none"/>
  </pattern>
  <pattern id="p-fields" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(-25)">
    <rect width="24" height="12" fill="rgba(170,120,20,.28)"/>
    <path d="M3 18 l3 -5 l3 5 M14 18 l3 -5 l3 5" stroke="#a87b12" stroke-width="1.6" fill="none"/>
  </pattern>
  <pattern id="p-mountains" width="60" height="44" patternUnits="userSpaceOnUse">
    <path d="M0 40 L18 8 L36 40 Z" fill="#5f646d"/><path d="M18 8 L12 19 L16 17 L19 21 L24 18 Z" fill="#f2f2f2"/>
    <path d="M26 42 L44 16 L62 42 Z" fill="#6c717a"/><path d="M44 16 L39 24 L43 22 L46 25 L49 23 Z" fill="#e8e8e8"/>
  </pattern>
  <pattern id="p-desert" width="50" height="26" patternUnits="userSpaceOnUse">
    <path d="M0 18 q12 -10 25 0 t25 0" fill="none" stroke="#c4a35e" stroke-width="2"/>
    <path d="M10 8 q8 -6 16 0" fill="none" stroke="#cdb06d" stroke-width="1.5"/>
  </pattern>
  <filter id="f-shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-opacity=".45"/></filter>
  <filter id="f-soft" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.5" stdDeviation="1.2" flood-opacity=".5"/></filter>
</defs>`;
}

export function boardBounds(board) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const h of board.hexes) { minX = Math.min(minX, h.x); maxX = Math.max(maxX, h.x); minY = Math.min(minY, h.y); maxY = Math.max(maxY, h.y); }
  const pad = 1.75;
  return { x: (minX - pad) * S, y: (minY - pad) * S, w: (maxX - minX + pad * 2) * S, h: (maxY - minY + pad * 2) * S };
}

function village(x, y, color, scale = 1.25) {
  const s = 15 * scale;
  return `<g transform="translate(${x} ${y})" filter="url(#f-shadow)">
    <path d="M${-s} ${s * .75} L${-s} ${-s * .15} L0 ${-s} L${s} ${-s * .15} L${s} ${s * .75} Z" fill="${color}" stroke="#20130a" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M${-s} ${-s * .15} L0 ${-s} L${s} ${-s * .15}" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="2"/>
  </g>`;
}
function town(x, y, color) {
  return `<g transform="translate(${x} ${y}) scale(1.2)" filter="url(#f-shadow)">
    <path d="M-22 14 L-22 -6 L-6 -6 L-6 -14 L5 -24 L16 -14 L16 -6 L22 -6 L22 14 Z" transform="translate(0 2)" fill="${color}" stroke="#20130a" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M-6 -12 L5 -22 L16 -12" transform="translate(0 2)" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="2"/>
    <rect x="-16" y="4" width="6" height="7" fill="rgba(0,0,0,.35)"/><rect x="4" y="4" width="6" height="7" fill="rgba(0,0,0,.35)"/>
  </g>`;
}
function banditSvg(x, y) {
  return `<g transform="translate(${x} ${y})" filter="url(#f-shadow)" pointer-events="none">
    <path d="M-13 24 Q-15 2 -7 -6 L7 -6 Q15 2 13 24 Z" fill="#2c2a2a" stroke="#000" stroke-width="1.5"/>
    <circle cx="0" cy="-13" r="9" fill="#2c2a2a" stroke="#000" stroke-width="1.5"/>
    <path d="M-7 -14 h14" stroke="#c8352b" stroke-width="3"/>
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
export function renderBoard(view, ui) {
  const tall = view.board.mapType === 'extended' && ui.landscape;
  FLAT = tall;
  const b = tall ? rotated(view.board) : view.board;
  const bb = boardBounds(b);
  const colorOf = pid => view.players[pid].color;
  let out = `<svg class="board" viewBox="${bb.x} ${bb.y} ${bb.w} ${bb.h}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${defs()}`;
  out += `<g id="zoomg" transform="${ui.zoomT || ''}">`;
  // sea + coast
  out += `<g>`;
  for (const h of b.hexes) out += `<polygon points="${hexPoints(h.x * S, h.y * S, S * 1.62)}" fill="#25639a"/>`;
  out += `</g><g opacity=".9">`;
  for (const h of b.hexes) out += `<polygon points="${hexPoints(h.x * S, h.y * S, S * 1.62)}" fill="url(#p-waves)"/>`;
  out += `</g><g>`;
  for (const h of b.hexes) out += `<polygon points="${hexPoints(h.x * S, h.y * S, S * 1.09)}" fill="#e4cf93"/>`;
  out += `</g>`;
  // harbors
  for (const hb of b.harbors) {
    const e = b.edges[hb.edge];
    const hx = hb.x * S, hy = hb.y * S;
    for (const vid of e.v) {
      const v = b.vertices[vid];
      out += `<line x1="${hx}" y1="${hy}" x2="${v.x * S}" y2="${v.y * S}" stroke="#7a5228" stroke-width="7" stroke-linecap="round"/>`;
      out += `<line x1="${hx}" y1="${hy}" x2="${v.x * S}" y2="${v.y * S}" stroke="#b07a3e" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="6 4"/>`;
    }
    const any = hb.type === 'any';
    const col = any ? '#f6ebcf' : RES_INFO[hb.type].color;
    out += `<g filter="url(#f-soft)"><circle cx="${hx}" cy="${hy}" r="29" fill="${col}" stroke="#5a3a1c" stroke-width="3"/>`;
    if (any) out += `<text x="${hx}" y="${hy + 7}" text-anchor="middle" font-size="20" font-weight="900" font-family="Georgia,serif" fill="#3a2612">3:1</text>`;
    else out += `<text x="${hx}" y="${hy - 1}" text-anchor="middle" font-size="24">${RES_INFO[hb.type].icon}</text><text x="${hx}" y="${hy + 18}" text-anchor="middle" font-size="13" font-weight="900" font-family="Georgia,serif" fill="#fff" stroke="#3a2612" stroke-width="2.5" paint-order="stroke">2:1</text>`;
    out += `</g>`;
  }
  // tiles
  for (const h of b.hexes) {
    const x = h.x * S, y = h.y * S;
    const pts = hexPoints(x, y, S * 0.985);
    const sel = ui.hexTargets && ui.hexTargets.has(h.id);
    out += `<g data-h="${h.id}">`;
    out += `<polygon points="${pts}" fill="url(#g-${h.terrain})" stroke="#3b2a14" stroke-width="2.5"/>`;
    out += `<polygon points="${hexPoints(x, y, S * 0.93)}" fill="url(#p-${h.terrain})" opacity=".95" pointer-events="none"/>`;
    if (h.token) {
      const red = h.token === 6 || h.token === 8;
      const hot = view.dice && view.dice[0] + view.dice[1] === h.token;
      out += `<g filter="url(#f-soft)" pointer-events="none"><circle cx="${x}" cy="${y}" r="27" fill="${hot ? '#fff3b0' : '#f3e6c4'}" stroke="${hot ? '#e0a92e' : '#8a6a3a'}" stroke-width="${hot ? 5 : 2.5}"/>`;
      out += `<text x="${x}" y="${y + 8}" text-anchor="middle" font-size="${red ? 27 : 24}" font-weight="900" font-family="Georgia,serif" fill="${red ? '#b8322a' : '#2a1a0b'}">${h.token}</text>`;
      const p = PIPS(h.token);
      for (let i = 0; i < p; i++) out += `<circle cx="${x + (i - (p - 1) / 2) * 5.5}" cy="${y + 17}" r="2" fill="${red ? '#b8322a' : '#2a1a0b'}"/>`;
      out += `</g>`;
    }
    if (sel) out += `<polygon class="hexsel" points="${hexPoints(x, y, S * 0.9)}" fill="rgba(255,230,120,.25)" stroke="#ffe066" stroke-width="7" pointer-events="none"/>`;
    out += `</g>`;
  }
  // roads
  for (const [eid, owner] of Object.entries(view.roads)) {
    const e = b.edges[eid];
    const a = b.vertices[e.v[0]], c = b.vertices[e.v[1]];
    const x1 = a.x * S + (c.x - a.x) * S * 0.15, y1 = a.y * S + (c.y - a.y) * S * 0.15;
    const x2 = a.x * S + (c.x - a.x) * S * 0.85, y2 = a.y * S + (c.y - a.y) * S * 0.85;
    const last = ui.lastRoad === +eid;
    out += `<g filter="url(#f-soft)"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#20130a" stroke-width="15" stroke-linecap="round"/>`;
    out += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${colorOf(owner)}" stroke-width="10" stroke-linecap="round"/>${last ? '' : ''}</g>`;
  }
  // road targets
  if (ui.edgeTargets) for (const eid of ui.edgeTargets) {
    const e = b.edges[eid];
    const a = b.vertices[e.v[0]], c = b.vertices[e.v[1]];
    const mx = (a.x + c.x) / 2 * S, my = (a.y + c.y) / 2 * S;
    out += `<line class="spot" x1="${a.x * S + (c.x - a.x) * S * .2}" y1="${a.y * S + (c.y - a.y) * S * .2}" x2="${a.x * S + (c.x - a.x) * S * .8}" y2="${a.y * S + (c.y - a.y) * S * .8}" stroke="#fff6c2" stroke-width="9" stroke-linecap="round" stroke-dasharray="4 8" pointer-events="none"/>`;
    out += `<circle data-e="${eid}" cx="${mx}" cy="${my}" r="30" fill="transparent"/>`;
    out += `<circle cx="${mx}" cy="${my}" r="9" fill="#ffe066" stroke="#5a3a1c" stroke-width="2" class="spot" pointer-events="none"/>`;
  }
  // buildings
  for (const [vid, bd] of Object.entries(view.buildings)) {
    const v = b.vertices[vid];
    out += bd.type === 'town' ? town(v.x * S, v.y * S, colorOf(bd.owner)) : village(v.x * S, v.y * S, colorOf(bd.owner));
  }
  // vertex targets
  if (ui.vertexTargets) for (const vid of ui.vertexTargets) {
    const v = b.vertices[vid];
    out += `<circle data-v="${vid}" cx="${v.x * S}" cy="${v.y * S}" r="32" fill="transparent"/>`;
    out += `<circle class="spot" cx="${v.x * S}" cy="${v.y * S}" r="13" fill="rgba(255,230,100,.85)" stroke="#5a3a1c" stroke-width="3" pointer-events="none"/>`;
  }
  // bandit
  const bh = b.hexes[view.bandit];
  out += banditSvg(bh.x * S + 40, bh.y * S - 18);
  out += `</g></svg>`;
  return out;
}
