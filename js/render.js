// SVG board renderer: illustrated tiles, beach-rimmed islands, 3D pieces.
import { PIPS } from './board.js';

const S = 100; // unit scale (hex radius)
const R3 = Math.sqrt(3);
const GROUND = {
  forest:    ['#79b552', '#4f8f3a'],
  hills:     ['#d88a55', '#b2603a'],
  pasture:   ['#b4dc72', '#86bf4f'],
  fields:    ['#f0cf6a', '#d6a63a'],
  mountains: ['#aab3a6', '#7f8b80'],
  desert:    ['#f3e2b0', '#dfc68a'],
  gold:      ['#f0d27a', '#c99a34'],
  fog:       ['#e9eef2', '#b9c3cc'],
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

// ---------- colour helpers ----------
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  return '#' + [r, g, b].map(c => Math.round(c).toString(16).padStart(2, '0')).join('');
}

// ---------- drawn art (local coords; (0,0) is where the object stands) ----------
const ART = {
  tree: `<ellipse cx="2" cy="1" rx="13" ry="4" fill="rgba(0,0,0,.22)"/><rect x="-2.5" y="-7" width="5" height="8" fill="#6b4423"/>
    <path d="M0 -24 L-15 -4 L0 -4 Z" fill="#2f7a34"/><path d="M0 -24 L15 -4 L0 -4 Z" fill="#1d5a26"/>
    <path d="M0 -33 L-12 -15 L0 -15 Z" fill="#3a8c3c"/><path d="M0 -33 L12 -15 L0 -15 Z" fill="#22652b"/>
    <path d="M0 -41 L-8 -26 L0 -26 Z" fill="#46a046"/><path d="M0 -41 L8 -26 L0 -26 Z" fill="#2a7232"/>`,
  bush: `<ellipse cx="1" cy="1" rx="11" ry="3.5" fill="rgba(0,0,0,.2)"/><rect x="-2" y="-6" width="4" height="7" fill="#6b4423"/>
    <circle cx="-5" cy="-11" r="7" fill="#3f8f3a"/><circle cx="5" cy="-12" r="7" fill="#2c7430"/><circle cx="0" cy="-18" r="7.5" fill="#4ea544"/>`,
  sheep: `<ellipse cx="1" cy="1" rx="12" ry="3.5" fill="rgba(0,0,0,.22)"/>
    <rect x="-7" y="-5" width="2.6" height="6" fill="#3a3530"/><rect x="4" y="-5" width="2.6" height="6" fill="#3a3530"/>
    <g fill="#fcfbf5" stroke="#c9c3b0" stroke-width="1"><circle cx="-6" cy="-10" r="5.5"/><circle cx="0" cy="-12" r="6.5"/><circle cx="6" cy="-10" r="5.5"/><circle cx="-2" cy="-6.5" r="5.5"/><circle cx="4" cy="-6.5" r="5"/></g>
    <ellipse cx="11" cy="-10" rx="3.6" ry="4.6" fill="#2d2a27"/><ellipse cx="9" cy="-14" rx="2.2" ry="1.2" fill="#2d2a27"/>`,
  bale: `<ellipse cx="3" cy="1" rx="17" ry="4" fill="rgba(0,0,0,.2)"/>
    <path d="M-13 -10 L-7 -16 L19 -16 L13 -10 Z" fill="#f8e08a"/><path d="M13 -10 L19 -16 L19 -6 L13 0 Z" fill="#b98a2c"/>
    <rect x="-13" y="-10" width="26" height="10" fill="#e2b445"/>
    <path d="M-9 -9 v8 M-4 -9 v8 M1 -9 v8 M6 -9 v8 M11 -9 v8" stroke="#c19232" stroke-width="1.2"/>
    <path d="M-13 -5 H13 L19 -11" stroke="#9c6d1c" stroke-width="1.4" fill="none"/>`,
  wheat: `<path d="M0 0 C-1 -10 -4 -16 -6 -22 M0 0 C0 -10 0 -18 0 -25 M0 0 C1 -10 4 -16 6 -22" stroke="#a87a1e" stroke-width="1.6" fill="none"/>
    <g fill="#e6b53c" stroke="#a87a1e" stroke-width=".8"><ellipse cx="-6" cy="-24" rx="2.2" ry="5" transform="rotate(-18 -6 -24)"/><ellipse cx="0" cy="-28" rx="2.2" ry="5.5"/><ellipse cx="6" cy="-24" rx="2.2" ry="5" transform="rotate(18 6 -24)"/></g>`,
  peak: `<ellipse cx="0" cy="1" rx="30" ry="5" fill="rgba(0,0,0,.2)"/>
    <path d="M0 -50 L-31 0 L3 0 Z" fill="#a7adb6"/><path d="M0 -50 L3 0 L31 0 Z" fill="#6c727c"/>
    <path d="M-12 -30 L-20 -14 L-8 -18 Z" fill="#8d939c"/><path d="M8 -24 L4 0 L18 0 Z" fill="#5d636c"/>
    <path d="M0 -50 L-10 -34 L-5 -36 L-1 -31 L4 -36 L9 -34 Z" fill="#fbfbfb"/>`,
  rock: `<path d="M-9 0 L-7 -7 L0 -10 L7 -6 L9 0 Z" fill="#8e949c"/><path d="M0 -10 L7 -6 L9 0 L2 0 Z" fill="#6a7078"/>`,
  pit: `<ellipse cx="0" cy="0" rx="28" ry="14" fill="#e3a274"/><ellipse cx="0" cy="1" rx="25" ry="12" fill="#a8482a"/>
    <ellipse cx="0" cy="3" rx="18" ry="8.5" fill="#8c3820"/><ellipse cx="0" cy="5" rx="10" ry="4.5" fill="#6c2915"/>
    <path d="M-25 1 Q0 -16 25 1" fill="none" stroke="#c96a42" stroke-width="2"/>`,
  bricks: `<ellipse cx="0" cy="1" rx="12" ry="3" fill="rgba(0,0,0,.2)"/>
    <g stroke="#5a200e" stroke-width="1"><rect x="-11" y="-6" width="10" height="5" fill="#b8492a"/><rect x="0" y="-6" width="10" height="5" fill="#c4562f"/><rect x="-6" y="-11" width="10" height="5" fill="#d0643a"/></g>`,
  tuft: `<path d="M-4 0 L-6 -6 M0 0 L0 -8 M4 0 L6 -6" stroke="#4f8a2c" stroke-width="1.8" stroke-linecap="round"/>`,
  dune: `<path d="M-28 0 Q-10 -14 6 -4 Q16 -10 28 0 Z" fill="#e2c88a"/><path d="M-28 0 Q-10 -14 6 -4" fill="none" stroke="#f8ecc8" stroke-width="2"/>`,
  cactus: `<ellipse cx="0" cy="1" rx="7" ry="2.5" fill="rgba(0,0,0,.2)"/><path d="M-2 0 V-18 Q0 -21 2 -18 V0 Z M2 -9 H6 V-14 M-2 -6 H-6 V-11" fill="#5d8f3e" stroke="#3f6a2a" stroke-width="2.2" stroke-linejoin="round"/>`,
  nugget: `<path d="M-8 0 L-6 -7 L1 -10 L8 -5 L7 0 Z" fill="#ffd84a" stroke="#946a00" stroke-width="1.4"/><path d="M-4 -6 L0 -8" stroke="#fff6c0" stroke-width="2" stroke-linecap="round"/>`,
  sparkle: `<path d="M0 -8 L1.6 -1.6 L8 0 L1.6 1.6 L0 8 L-1.6 1.6 L-8 0 L-1.6 -1.6 Z" fill="#fffbe0"/>`,
  cloud: `<g fill="rgba(255,255,255,.85)"><circle cx="-10" cy="-4" r="9"/><circle cx="2" cy="-9" r="11"/><circle cx="13" cy="-3" r="8"/><rect x="-18" y="-4" width="38" height="8" rx="4"/></g>`,
};

// Small resource icons (box -20..20), shared by harbors and the UI.
const RES_ART = {
  timber: `<g transform="translate(0 4)"><g stroke="#4a2c12" stroke-width="1.5"><rect x="-16" y="-4" width="26" height="9" rx="4" fill="#9b6533"/><rect x="-12" y="-13" width="26" height="9" rx="4" fill="#a8703a"/></g>
    <g stroke="#4a2c12" stroke-width="1.5"><circle cx="10" cy="0.5" r="4.5" fill="#e8c48a"/><circle cx="14" cy="-8.5" r="4.5" fill="#e8c48a"/></g></g>`,
  clay: `<g transform="translate(0 6)" stroke="#5a200e" stroke-width="1.5"><rect x="-17" y="-8" width="16" height="8" fill="#b8492a"/><rect x="1" y="-8" width="16" height="8" fill="#c4562f"/><rect x="-8" y="-16" width="16" height="8" fill="#d8693d"/></g>`,
  wool: `<g transform="translate(-1 9) scale(1.3)">${ART.sheep.replace(/<ellipse cx="1" cy="1"[^>]*\/>/, '')}</g>`,
  grain: `<g transform="translate(0 15) scale(1.15)">${ART.wheat}</g>`,
  ore: `<g transform="translate(0 7)"><path d="M-16 0 L-12 -12 L-2 -17 L10 -13 L16 -2 L12 0 Z" fill="#9aa1aa" stroke="#3e434a" stroke-width="1.5"/><path d="M-2 -17 L10 -13 L16 -2 L4 -6 Z" fill="#6f757e"/><path d="M-9 -8 L-4 -10" stroke="#e3e7ec" stroke-width="2"/></g>`,
};
export function resIcon(k, size = 22) {
  return `<svg class="ricon" width="${size}" height="${size}" viewBox="-20 -20 40 40" aria-hidden="true">${RES_ART[k] || ''}</svg>`;
}
export function pieceIcon(k, color = '#c8352b', size = 30) {
  const body = k === 'road' ? `<g transform="rotate(-20)">${roadShape(-17, 17, color)}</g>`
    : k === 'ship' ? `<g transform="translate(0 10) scale(.9)">${boat(color)}</g>`
    : k === 'village' ? `<g transform="translate(0 6) scale(1.1)">${house(color)}</g>`
    : k === 'town' ? `<g transform="translate(0 7) scale(.95)">${townShape(color)}</g>`
    : `<g><rect x="-11" y="-15" width="22" height="30" rx="3" fill="#f3e6c4" stroke="#5a3d1c" stroke-width="2"/><rect x="-7" y="-11" width="14" height="22" rx="2" fill="none" stroke="#b08a4a" stroke-width="1.5"/><circle r="5" fill="#c8352b"/></g>`;
  return `<svg class="picon" width="${size}" height="${size}" viewBox="-20 -20 40 40" aria-hidden="true">${body}</svg>`;
}

// ---------- pieces ----------
function house(color) {
  const d = shade(color, -0.35), r = shade(color, -0.18), hl = shade(color, 0.35);
  return `<path d="M10 9 L10 -3 L17 -8 L17 4 Z" fill="${d}" stroke="#1a0f06" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M-2 -14 L10 -3 L17 -8 L5 -19 Z" fill="${r}" stroke="#1a0f06" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M-12 9 L-12 -3 L-2 -14 L10 -3 L10 9 Z" fill="${color}" stroke="#1a0f06" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M-10 -3 L-2 -12" stroke="${hl}" stroke-width="2" stroke-linecap="round"/>
    <rect x="-4.5" y="1" width="5" height="8" fill="rgba(0,0,0,.35)"/>`;
}
function townShape(color) {
  const d = shade(color, -0.35), r = shade(color, -0.18), hl = shade(color, 0.35);
  return `<path d="M14 10 L14 -10 L20 -15 L20 5 Z" fill="${d}" stroke="#1a0f06" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M4 -10 L9 -22 L20 -15 L14 -10 Z" fill="${r}" stroke="#1a0f06" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M2 10 L2 -10 L9 -22 L14 -10 L14 10 Z" fill="${shade(color, -0.08)}" stroke="#1a0f06" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M-18 10 L-18 -2 L-8 -12 L2 -2 L2 10 Z" fill="${color}" stroke="#1a0f06" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M-16 -2 L-8 -10" stroke="${hl}" stroke-width="2" stroke-linecap="round"/>
    <rect x="-10" y="2" width="4.5" height="8" fill="rgba(0,0,0,.35)"/><rect x="6" y="-6" width="4" height="5" fill="rgba(0,0,0,.35)"/>`;
}
function roadShape(x1, x2, color) {
  const d = shade(color, -0.4), hl = shade(color, 0.4), w = x2 - x1;
  return `<rect x="${x1}" y="-2" width="${w}" height="9" rx="2" fill="${d}" stroke="#1a0f06" stroke-width="1.6"/>
    <rect x="${x1}" y="-6" width="${w}" height="9" rx="2" fill="${color}" stroke="#1a0f06" stroke-width="1.8"/>
    <path d="M${x1 + 3} -4 H${x2 - 3}" stroke="${hl}" stroke-width="1.8" stroke-linecap="round"/>`;
}
function boat(color, dark = false) {
  const hull = dark ? '#2a2120' : '#8a5a2f', hullD = dark ? '#151010' : '#5e3b1b', sail = dark ? '#2b2b2b' : '#fbf6e8';
  return `<ellipse cx="0" cy="2" rx="24" ry="5" fill="rgba(10,40,70,.35)"/>
    <path d="M-22 -4 L22 -4 L15 6 L-15 6 Z" fill="${hull}" stroke="#1a0f06" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M-19 0 L19 0" stroke="${hullD}" stroke-width="2"/>
    <path d="M-1 -4 L-1 -36" stroke="#4a2e16" stroke-width="2.4"/>
    <path d="M1 -33 Q16 -22 13 -7 L1 -7 Z" fill="${sail}" stroke="#1a0f06" stroke-width="1.5"/>
    <path d="M-3 -30 Q-15 -20 -13 -8 L-3 -8 Z" fill="${sail}" stroke="#1a0f06" stroke-width="1.5" opacity=".95"/>
    <path d="M2 -20 Q12 -17 13 -13 L2 -13 Z" fill="${color}"/>
    <path d="M-1 -36 L10 -39 L-1 -42 Z" fill="${color}" stroke="#1a0f06" stroke-width="1"/>`;
}
const at = (x, y, inner, cls = '', scale = 1) => `<g class="${cls}" style="transform-origin:${x}px ${y}px"><g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale})" filter="url(#f-soft)">${inner}</g></g>`;
const village = (x, y, c, cls) => at(x, y, house(c), cls, 1.55);
const town = (x, y, c, cls) => at(x, y, townShape(c), cls, 1.6);
const ship = (x, y, c, cls) => at(x, y + 10, boat(c), cls, 1.2);
function banditSvg(x, y) {
  return `<g transform="translate(${x} ${y})" filter="url(#f-soft)" pointer-events="none">
    <ellipse cx="0" cy="27" rx="16" ry="5" fill="rgba(0,0,0,.3)"/>
    <path d="M-15 27 Q-17 3 -8 -6 L8 -6 Q17 3 15 27 Z" fill="#2a2726" stroke="#000" stroke-width="1.8"/>
    <path d="M-10 24 Q-12 6 -6 -2" stroke="#555" stroke-width="2.5" fill="none"/>
    <circle cx="0" cy="-14" r="10.5" fill="#2a2726" stroke="#000" stroke-width="1.8"/><circle cx="-3" cy="-17" r="3" fill="#555"/>
  </g>`;
}
const raiderSvg = (x, y) => `<g transform="translate(${x} ${y + 14}) scale(1.5)" filter="url(#f-soft)" pointer-events="none">${boat('#9b1c1c', true)}<circle cx="7" cy="-21" r="3" fill="#e8e0d0"/></g>`;

// ---------- defs ----------
const FR = 'filterUnits="userSpaceOnUse" x="-5000" y="-5000" width="10000" height="10000"';
function defs() {
  return `<defs>
  ${Object.entries(GROUND).map(([k, c]) => `<radialGradient id="g-${k}" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></radialGradient>`).join('')}
  <radialGradient id="g-token" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#ecdcb4"/></radialGradient>
  ${Object.entries(ART).map(([k, v]) => `<g id="a-${k}">${v}</g>`).join('')}
  <clipPath id="hexclip"><polygon points="${hexPoints(0, 0, S * 0.94)}"/></clipPath>
  <filter id="f-shadow" ${FR}><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-opacity=".5"/></filter>
  <filter id="f-soft" ${FR}><feDropShadow dx="0" dy="2" stdDeviation="1.5" flood-opacity=".45"/></filter>
</defs>`;
}

// ---------- tile decoration ----------
function rng(seed) { let s = seed * 2654435761 >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const decoCache = new Map();
function slots(seed, n, minD, inner = 0.47, outer = 0.74) {
  const r = rng(seed), pts = [];
  for (let tries = 0; tries < 400 && pts.length < n; tries++) {
    const a = r() * Math.PI * 2, d = inner + (outer - inner) * Math.sqrt(r());
    const x = Math.cos(a) * d, y = Math.sin(a) * d * 1.02 + 0.06;
    if (Math.abs(x) > 0.8 || Math.abs(y) > 0.78) continue;
    if (Math.abs(x) * 0.5 + Math.abs(y) * 0.866 > 0.76) continue; // keep inside the hex
    if (pts.some(p => Math.hypot(p[0] - x, p[1] - y) < minD)) continue;
    pts.push([x, y, r()]);
  }
  return pts.sort((a, b) => a[1] - b[1]);
}
function decoration(terrain, seed) {
  const key = terrain + seed + (FLAT ? 'f' : '');
  if (decoCache.has(key)) return decoCache.get(key);
  const use = (id, x, y, s = 1, flip = false) => `<use href="#a-${id}" transform="translate(${(x * S).toFixed(1)} ${(y * S).toFixed(1)}) scale(${flip ? -s * 1.35 : s * 1.35} ${s * 1.35})"/>`;
  let o = '';
  if (terrain === 'forest') {
    for (const [x, y, q] of slots(seed, 12, 0.22, 0.44, 0.84)) o += use(q < 0.18 ? 'bush' : 'tree', x, y + 0.08, 0.8 + q * 0.3, q > 0.5);
  } else if (terrain === 'pasture') {
    for (const [x, y] of slots(seed + 7, 7, 0.18, 0.42, 0.8)) o += use('tuft', x, y, 1);
    for (const [x, y, q] of slots(seed, 4, 0.36, 0.5, 0.74)) o += use('sheep', x, y + 0.06, 1 + q * 0.2, q > 0.5);
    o += use('bush', -0.6, -0.28, 0.7);
  } else if (terrain === 'fields') {
    for (const [x, y, q] of slots(seed, 5, 0.38, 0.5, 0.76)) o += q < 0.3 ? use('wheat', x, y + 0.1, 1.1, q > 0.15) : use('bale', x - 0.05, y + 0.08, 0.9 + q * 0.2, q > 0.7);
  } else if (terrain === 'mountains') {
    const sp = slots(seed, 3, 0.55, 0.5, 0.72);
    for (const [x, y, q] of sp) o += use('peak', x, y + 0.16, 0.8 + q * 0.25, q > 0.5);
    for (const [x, y] of slots(seed + 3, 2, 0.3, 0.5, 0.78)) o += use('rock', x, y + 0.1, 0.8);
  } else if (terrain === 'hills') {
    const sp = slots(seed, 2, 0.6, 0.5, 0.66);
    for (const [x, y, q] of sp) o += use('pit', x, y, 0.75 + q * 0.15);
    for (const [x, y] of slots(seed + 5, 2, 0.35, 0.5, 0.78)) o += use('bricks', x, y + 0.08, 0.9);
    for (const [x, y] of slots(seed + 9, 3, 0.3, 0.45, 0.8)) o += use('tuft', x, y, 1);
  } else if (terrain === 'desert') {
    for (const [x, y, q] of slots(seed, 3, 0.5, 0.35, 0.7)) o += use('dune', x, y + 0.1, 0.9 + q * 0.3, q > 0.5);
    for (const [x, y] of slots(seed + 4, 2, 0.5, 0.45, 0.72)) o += use('cactus', x, y + 0.08, 0.9);
    for (const [x, y] of slots(seed + 8, 2, 0.4, 0.45, 0.78)) o += use('rock', x, y + 0.06, 0.8);
  } else if (terrain === 'gold') {
    o += `<path d="M${-0.8 * S} ${-0.15 * S} C ${-0.3 * S} ${-0.5 * S}, ${-0.1 * S} ${0.45 * S}, ${0.75 * S} ${0.2 * S}" stroke="#4aa7d8" stroke-width="13" fill="none" stroke-linecap="round" opacity=".9"/>
      <path d="M${-0.8 * S} ${-0.15 * S} C ${-0.3 * S} ${-0.5 * S}, ${-0.1 * S} ${0.45 * S}, ${0.75 * S} ${0.2 * S}" stroke="#bfe8ff" stroke-width="3" fill="none" stroke-dasharray="8 10"/>`;
    for (const [x, y, q] of slots(seed, 5, 0.28, 0.45, 0.76)) o += use('nugget', x, y, 0.9 + q * 0.4, q > 0.5);
    for (const [x, y] of slots(seed + 2, 4, 0.3, 0.42, 0.8)) o += use('sparkle', x, y - 0.1, 0.9);
  } else if (terrain === 'fog') {
    for (const [x, y, q] of slots(seed, 4, 0.45, 0.3, 0.7)) o += use('cloud', x, y, 0.95 + q * 0.4, q > 0.5);
  }
  decoCache.set(key, o);
  return o;
}

// ---------- geometry ----------
export function boardBounds(board) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const h of board.hexes) { minX = Math.min(minX, h.x); maxX = Math.max(maxX, h.x); minY = Math.min(minY, h.y); maxY = Math.max(maxY, h.y); }
  const px = board.voyages ? 1.0 : 1.75, py = board.voyages ? 1.05 : 1.75;
  return { x: (minX - px) * S, y: (minY - py) * S, w: (maxX - minX + px * 2) * S, h: (maxY - minY + py * 2) * S };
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

// fit the board into the free screen area between the side panels
function fitBox(bb, fit) {
  if (!fit || !fit.W || !fit.H) return [bb.x, bb.y, bb.w, bb.h];
  const fw = Math.max(80, fit.W - fit.L - fit.R), fh = Math.max(80, fit.H - fit.T - fit.B);
  const s = Math.min(fw / bb.w, fh / bb.h);
  return [bb.x - (fit.L + (fw - bb.w * s) / 2) / s, bb.y - (fit.T + (fh - bb.h * s) / 2) / s, fit.W / s, fit.H / s];
}

// faint hex grid over the open ocean
function oceanGrid(b, vb) {
  const h0 = b.hexes[0];
  const land = b.hexes.filter(h => h.terrain !== 'sea');
  let d = '';
  const minX = vb[0] / S - 2, maxX = (vb[0] + vb[2]) / S + 2, minY = vb[1] / S - 2, maxY = (vb[1] + vb[3]) / S + 2;
  const n = Math.ceil(Math.max(maxX - minX, maxY - minY) / 1.5) + 4;
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const x = FLAT ? h0.x + 1.5 * j : h0.x + R3 * (i + j / 2), y = FLAT ? h0.y + R3 * (i + j / 2) : h0.y + 1.5 * j;
    if (x < minX || x > maxX || y < minY || y > maxY) continue;
    if (land.some(h => Math.abs(h.x - x) < 0.5 && Math.abs(h.y - y) < 0.5)) continue;
    d += 'M' + hexPoints(x * S, y * S).replace(/ /g, ' L') + 'Z';
  }
  return `<path d="${d}" fill="none" stroke="rgba(190,225,255,.13)" stroke-width="2.5" pointer-events="none"/>`;
}

export function renderBoard(view, ui) {
  const tall = view.board.mapType === 'extended' && !view.board.voyages && ui.landscape;
  FLAT = tall;
  const b = tall ? rotated(view.board) : view.board;
  const vb = fitBox(boardBounds(b), ui.fit);
  const colorOf = pid => view.players[pid].color;
  const fresh = ui.fresh || { v: new Set(), e: new Set(), h: new Set() };
  const pend = ui.pending;
  const vbs = vb.map(n => n.toFixed(1)).join(' ');
  let out = `<svg class="board" viewBox="${vbs}" data-vb="${vbs}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${defs()}<g>`;
  out += oceanGrid(b, vb);
  const land = b.hexes.filter(h => isLandT(h.terrain) || h.terrain === 'fog');
  // shallows and beach under each island
  const under = (r, fill, sw, op = 1) => `<g opacity="${op}" pointer-events="none">${land.map(h => `<polygon points="${hexPoints(h.x * S, h.y * S, S * r)}" fill="${fill}" stroke="${fill}" stroke-width="${sw}" stroke-linejoin="round"/>`).join('')}</g>`;
  out += under(1.42, '#3d9fc0', 34, 0.35) + under(1.26, '#56b8cf', 26, 0.55) + under(1.12, '#ecd59a', 22) + under(1.04, '#f6e7b8', 8);
  // harbors: wooden piers plus a marker
  for (const hb of b.harbors) {
    const e = b.edges[hb.edge];
    const hx = hb.x * S, hy = hb.y * S;
    for (const vid of e.v) {
      const v = b.vertices[vid];
      out += `<line x1="${hx}" y1="${hy}" x2="${v.x * S}" y2="${v.y * S}" stroke="#4a2e16" stroke-width="9" stroke-linecap="round"/>`;
      out += `<line x1="${hx}" y1="${hy}" x2="${v.x * S}" y2="${v.y * S}" stroke="#c8955a" stroke-width="6" stroke-dasharray="7 4"/>`;
    }
    const any = hb.type === 'any';
    out += `<g filter="url(#f-soft)" pointer-events="none"><circle cx="${hx}" cy="${hy}" r="27" fill="#f7ecd0" stroke="#5a3d1c" stroke-width="3"/>`;
    if (any) out += `<text x="${hx}" y="${hy + 8}" text-anchor="middle" font-size="22" font-weight="900" font-family="Georgia,serif" fill="#3a2612">3:1</text>`;
    else out += `<g transform="translate(${hx} ${hy - 3}) scale(1.05)">${RES_ART[hb.type]}</g><text x="${hx}" y="${hy + 31}" text-anchor="middle" font-size="17" font-weight="900" font-family="system-ui,sans-serif" fill="#fff" stroke="#1d2a38" stroke-width="4" paint-order="stroke">2:1</text>`;
    out += `</g>`;
  }
  // tiles
  for (const h of b.hexes) {
    const x = h.x * S, y = h.y * S, t = h.terrain;
    const sel = ui.hexTargets && ui.hexTargets.has(h.id);
    const hot = ui.hotHexes && ui.hotHexes.has(h.id);
    out += `<g data-h="${h.id}" class="${fresh.h.has(h.id) ? 'reveal' : ''}" style="transform-origin:${x}px ${y}px">`;
    if (t === 'sea') {
      out += `<polygon points="${hexPoints(x, y, S)}" fill="rgba(255,255,255,0.001)" stroke="rgba(190,225,255,.13)" stroke-width="2.5"/>`;
    } else {
      out += `<polygon points="${hexPoints(x, y, S * 0.97)}" fill="url(#g-${t})" stroke="#f3e2b0" stroke-width="7" stroke-linejoin="round"/>`;
      out += `<polygon points="${hexPoints(x, y, S * 0.97)}" fill="none" stroke="rgba(90,60,25,.55)" stroke-width="1.5" pointer-events="none"/>`;
      out += `<g transform="translate(${x} ${y})" clip-path="url(#hexclip)" pointer-events="none">${decoration(t, h.id * 31 + 7)}</g>`;
    }
    if (hot) out += `<polygon class="hotglow" points="${hexPoints(x, y, S * 0.9)}" fill="rgba(255,240,150,.3)" stroke="#ffe066" stroke-width="7" pointer-events="none"/>`;
    if (t === 'fog') out += `<text x="${x}" y="${y + 17}" text-anchor="middle" font-size="50" font-weight="900" font-family="Georgia,serif" fill="rgba(70,85,100,.7)" stroke="#fff" stroke-width="3" paint-order="stroke" pointer-events="none">?</text>`;
    if (h.token) {
      const red = h.token === 6 || h.token === 8, ink = red ? '#c1271d' : '#2a1a0a';
      out += `<g filter="url(#f-soft)" pointer-events="none"><circle cx="${x}" cy="${y + 4}" r="36" fill="${hot ? '#fff3b0' : 'url(#g-token)'}" stroke="${hot ? '#f0b020' : '#9a7a48'}" stroke-width="${hot ? 6 : 2.5}"/>`;
      out += `<circle cx="${x}" cy="${y + 4}" r="31" fill="none" stroke="rgba(150,115,60,.35)" stroke-width="1.5"/>`;
      out += `<text x="${x}" y="${y + 17}" text-anchor="middle" font-size="${red ? 38 : 35}" font-weight="900" font-family="Georgia,'Times New Roman',serif" fill="${ink}">${h.token}</text>`;
      const p = PIPS(h.token);
      for (let i = 0; i < p; i++) out += `<circle cx="${x + (i - (p - 1) / 2) * 6.5}" cy="${y + 28}" r="2.6" fill="${ink}"/>`;
      out += `</g>`;
    }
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
    const s = seg(eid, 0.2);
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    let ang = s.ang; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
    // extrusion goes straight down the screen, the bar itself follows the edge
    const d = shade(color, -0.42), hl = shade(color, 0.4);
    const bar = (fill, dy, sw) => `<g transform="translate(${s.mx.toFixed(1)} ${(s.my + dy).toFixed(1)}) rotate(${ang.toFixed(1)})"><rect x="${-len / 2}" y="-6.5" width="${len}" height="13" rx="3" fill="${fill}" stroke="#1a0f06" stroke-width="${sw}"/></g>`;
    return `<g class="${cls}" style="transform-origin:${s.mx}px ${s.my}px"><g filter="url(#f-soft)">${bar(d, 6, 2.2)}${bar(color, 0, 2.4)}
      <g transform="translate(${s.mx.toFixed(1)} ${s.my.toFixed(1)}) rotate(${ang.toFixed(1)})"><path d="M${-len / 2 + 5} -3 H${len / 2 - 5}" stroke="${hl}" stroke-width="2.5" stroke-linecap="round"/></g></g></g>`;
  };
  const shipSvg = (eid, color, cls = '') => { const s = seg(eid); return ship(s.mx, s.my, color, cls); };
  for (const [eid, owner] of Object.entries(view.roads)) out += roadSvg(eid, colorOf(owner), fresh.e.has(+eid) ? 'pop' : '');
  for (const [eid, owner] of Object.entries(view.ships || {})) out += shipSvg(eid, colorOf(owner), fresh.e.has(+eid) ? 'pop' : '');
  if (pend && (pend.kind === 'road' || pend.kind === 'ship')) out += `<g opacity=".72" class="ghost">${pend.kind === 'ship' ? shipSvg(pend.id, ui.myColor) : roadSvg(pend.id, ui.myColor)}</g>`;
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
  // buildings, drawn top to bottom so nearer ones overlap
  const blds = Object.entries(view.buildings).map(([vid, bd]) => [+vid, bd]).sort((p, q) => b.vertices[p[0]].y - b.vertices[q[0]].y);
  for (const [vid, bd] of blds) {
    const v = b.vertices[vid];
    if (pend && pend.kind === 'town' && pend.id === vid) continue;
    const cls = fresh.v.has(vid) ? 'pop' : '';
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
  out += banditSvg(bh.x * S + 50, bh.y * S - 20);
  if (view.raider !== null && view.raider !== undefined) { const rh = b.hexes[view.raider]; out += raiderSvg(rh.x * S, rh.y * S); }
  if (pend && pend.kind === 'bandit') {
    const h = b.hexes[pend.id];
    out += `<polygon points="${hexPoints(h.x * S, h.y * S, S * 0.88)}" fill="rgba(0,0,0,.18)" stroke="#fff" stroke-width="8" pointer-events="none"/>`;
    out += `<g opacity=".75">${h.terrain === 'sea' ? raiderSvg(h.x * S, h.y * S) : banditSvg(h.x * S + 50, h.y * S - 20)}</g>`;
  }
  out += `</g></svg>`;
  return out;
}

// Screen position of a hex (for flying animations).
export function hexCenterOnScreen(hexId) {
  const g = document.querySelector(`#zoomer g[data-h="${hexId}"] polygon`);
  if (!g) return null;
  const r = g.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
