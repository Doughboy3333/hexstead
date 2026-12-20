// SVG board renderer: illustrated tiles, beach-rimmed islands, 3D pieces.
import { PIPS } from './board.js';
import { ARTMAP } from './artmap.js';

// ---------- painted art (Gemini set in /art); anything missing falls back to the drawn version ----------
export const hasArt = n => !!ARTMAP[n];
export const artUrl = n => `art/${n}.webp`;
const CID = { '#c8352b': 'red', '#2f5fb3': 'blue', '#e27a1f': 'orange', '#f1ede2': 'white', '#3d8b3d': 'green', '#7a4b2a': 'brown' };
export const colorId = hex => CID[String(hex || '').toLowerCase()] || 'red';
// image in SVG, bottom-centre at (cx, by), height h (board units)
function artImg(n, cx, by, h, extra = '') {
  const [w0, h0] = ARTMAP[n], w = h * w0 / h0;
  return `<image href="${artUrl(n)}" x="${(cx - w / 2).toFixed(1)}" y="${(by - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" ${extra}/>`;
}
// image centred at (cx, cy) with width w
function artMid(n, cx, cy, w, extra = '') {
  const [w0, h0] = ARTMAP[n], h = w * h0 / w0;
  return `<image href="${artUrl(n)}" x="${(cx - w / 2).toFixed(1)}" y="${(cy - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" ${extra}/>`;
}
const RES_ARTNAME = { timber: 'res_timber', clay: 'res_brick', wool: 'res_wool', grain: 'res_grain', ore: 'res_ore', coin: 'res_coin', cloth: 'res_cloth' };

const S = 100; // unit scale (hex radius)
const R3 = Math.sqrt(3);
const GROUND = {
  forest:    ['#88c45c', '#5c9c41'],
  hills:     ['#e6995f', '#c46c3f'],
  pasture:   ['#c4e77e', '#95cb56'],
  fields:    ['#f8da74', '#e2b445'],
  mountains: ['#bcc5b7', '#919d8f'],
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
  tree: `<ellipse cx="3" cy="1" rx="13" ry="4" fill="rgba(0,30,0,.3)"/><rect x="-2.5" y="-8" width="5" height="9" fill="#5a3a1c"/>
    <path d="M0 -26 L-16 -4 Q0 -1 16 -4 Z" fill="#1f5e27"/><path d="M0 -26 L-16 -4 Q-6 -3 0 -3 Z" fill="#2f7d36"/>
    <path d="M0 -36 L-13 -16 Q0 -13 13 -16 Z" fill="#236a2c"/><path d="M0 -36 L-13 -16 Q-5 -14 0 -14 Z" fill="#3b913f"/>
    <path d="M0 -46 L-9 -27 Q0 -25 9 -27 Z" fill="#2a7632"/><path d="M0 -46 L-9 -27 Q-4 -26 0 -26 Z" fill="#4eaa4a"/>
    <path d="M-1 -44 L-5 -30" stroke="#8fd37a" stroke-width="1.2" opacity=".7"/>`,
  bush: `<ellipse cx="2" cy="1" rx="12" ry="3.5" fill="rgba(0,30,0,.28)"/><rect x="-2" y="-7" width="4" height="8" fill="#5a3a1c"/>
    <circle cx="-6" cy="-12" r="8" fill="#2f7d32"/><circle cx="6" cy="-13" r="8" fill="#256a2a"/><circle cx="0" cy="-20" r="8.5" fill="#46a043"/><circle cx="-3" cy="-23" r="3.5" fill="#7cc865" opacity=".7"/>`,
  sheep: `<ellipse cx="1" cy="1.5" rx="13" ry="3.5" fill="rgba(0,30,0,.28)"/>
    <rect x="-7" y="-5" width="2.6" height="6.5" rx="1" fill="#2e2a26"/><rect x="4" y="-5" width="2.6" height="6.5" rx="1" fill="#2e2a26"/>
    <g fill="#fffdf6" stroke="#bdb6a2" stroke-width=".9"><circle cx="-7" cy="-10" r="5.5"/><circle cx="-1" cy="-13" r="6.5"/><circle cx="5.5" cy="-11" r="5.5"/><circle cx="-3" cy="-6.5" r="5.5"/><circle cx="3.5" cy="-6.5" r="5"/></g>
    <circle cx="-3" cy="-14" r="3" fill="#fff" opacity=".9"/>
    <ellipse cx="11" cy="-10" rx="3.8" ry="4.8" fill="#2a2724"/><ellipse cx="8.6" cy="-14" rx="2.4" ry="1.2" fill="#2a2724"/><circle cx="12" cy="-11" r=".9" fill="#fff"/>`,
  bale: `<ellipse cx="4" cy="1.5" rx="18" ry="4.5" fill="rgba(60,30,0,.28)"/>
    <path d="M-14 -11 L-7 -18 L20 -18 L13 -11 Z" fill="#fbe596"/><path d="M13 -11 L20 -18 L20 -7 L13 0 Z" fill="#b5862a"/>
    <rect x="-14" y="-11" width="27" height="11" fill="#e8b947"/>
    <path d="M-11 -10 v9 M-7 -10 v9 M-3 -10 v9 M1 -10 v9 M5 -10 v9 M9 -10 v9" stroke="#c99a33" stroke-width="1.1"/>
    <path d="M-5 -18 L-12 -11 M4 -18 L-3 -11 M13 -18 L6 -11" stroke="#e6c46a" stroke-width="1"/>
    <path d="M-14 -5.5 H13 L20 -12.5" stroke="#8f5f14" stroke-width="1.6" fill="none"/>`,
  wheat: `<path d="M0 0 C-1 -10 -4 -16 -6 -22 M0 0 C0 -10 0 -18 0 -26 M0 0 C1 -10 4 -16 6 -22 M0 0 C-2 -8 -8 -12 -10 -16 M0 0 C2 -8 8 -12 10 -16" stroke="#a87a1e" stroke-width="1.5" fill="none"/>
    <g fill="#f0c246" stroke="#a87a1e" stroke-width=".7"><ellipse cx="-6" cy="-24" rx="2.2" ry="5" transform="rotate(-18 -6 -24)"/><ellipse cx="0" cy="-29" rx="2.3" ry="5.5"/><ellipse cx="6" cy="-24" rx="2.2" ry="5" transform="rotate(18 6 -24)"/><ellipse cx="-10" cy="-18" rx="2" ry="4.5" transform="rotate(-35 -10 -18)"/><ellipse cx="10" cy="-18" rx="2" ry="4.5" transform="rotate(35 10 -18)"/></g>`,
  peak: `<ellipse cx="0" cy="2" rx="34" ry="6" fill="rgba(0,0,0,.22)"/>
    <path d="M0 -56 L-36 0 L4 0 Z" fill="#b3b9c1"/><path d="M0 -56 L4 0 L36 0 Z" fill="#6b717b"/>
    <path d="M-14 -34 L-24 -14 L-9 -20 L-15 -6 L-4 -12 Z" fill="#949aa3"/><path d="M8 -30 L4 -10 L14 -4 L20 0 L28 0 Z" fill="#585e67"/>
    <path d="M0 -56 L-12 -38 L-6 -40 L-2 -34 L3 -40 L10 -37 Z" fill="#fdfdfd"/><path d="M0 -56 L3 -40 L10 -37 Z" fill="#dfe3e8"/>
    <path d="M-30 0 Q-20 -6 -10 0 Z M10 0 Q22 -7 34 0 Z" fill="#7d8a76"/>`,
  peak2: `<path d="M0 -40 L-28 0 L4 0 Z" fill="#a3a9b2"/><path d="M0 -40 L4 0 L28 0 Z" fill="#62686f"/><path d="M0 -40 L-8 -28 L-3 -29 L1 -25 L6 -28 Z" fill="#fafafa"/>`,
  rock: `<ellipse cx="1" cy="1" rx="10" ry="2.5" fill="rgba(0,0,0,.2)"/><path d="M-9 0 L-7 -7 L0 -10 L7 -6 L9 0 Z" fill="#9aa0a8"/><path d="M0 -10 L7 -6 L9 0 L2 0 Z" fill="#6a7078"/><path d="M-6 -6 L-1 -8.5" stroke="#d6dade" stroke-width="1.3"/>`,
  pit: `<ellipse cx="0" cy="0" rx="34" ry="17" fill="#eab084"/><ellipse cx="0" cy="1" rx="31" ry="15" fill="#b4532f"/>
    <ellipse cx="0" cy="3" rx="24" ry="11" fill="#cf6d42"/><ellipse cx="0" cy="4" rx="22" ry="10" fill="#9a4024"/>
    <ellipse cx="0" cy="6" rx="15" ry="6.5" fill="#b85a35"/><ellipse cx="0" cy="7" rx="13" ry="5.5" fill="#7e2f18"/>
    <ellipse cx="0" cy="8.5" rx="6" ry="2.4" fill="#5c1f0e"/>
    <path d="M-31 1 Q0 -20 31 1" fill="none" stroke="#f0bd93" stroke-width="2"/>
    <g fill="#6e4a2a"><rect x="14" y="-12" width="12" height="3" rx="1.5" transform="rotate(-12 14 -12)"/><rect x="17" y="-8" width="11" height="3" rx="1.5" transform="rotate(-12 17 -8)"/></g>`,
  bricks: `<ellipse cx="0" cy="1" rx="13" ry="3" fill="rgba(0,0,0,.22)"/>
    <g stroke="#5a200e" stroke-width="1"><rect x="-12" y="-6" width="11" height="5.5" fill="#b8492a"/><rect x="0" y="-6" width="11" height="5.5" fill="#c4562f"/><rect x="-6" y="-11.5" width="11" height="5.5" fill="#d8693d"/></g>
    <path d="M-12 -6 h23 M-6 -11.5 h11" stroke="#f2a07a" stroke-width="1"/>`,
  log: `<ellipse cx="0" cy="1" rx="13" ry="2.5" fill="rgba(0,0,0,.2)"/><rect x="-12" y="-6" width="22" height="6" rx="3" fill="#8a5a2f" stroke="#4a2c12" stroke-width="1"/><ellipse cx="10" cy="-3" rx="2.5" ry="3" fill="#e2bd86" stroke="#4a2c12" stroke-width="1"/>`,
  tuft: `<path d="M-4 0 L-7 -7 M-1 0 L-2 -9 M2 0 L3 -9 M5 0 L8 -6" stroke="#3f7e25" stroke-width="1.6" stroke-linecap="round"/><path d="M-1 0 L-2 -9" stroke="#8fcf5a" stroke-width="1" stroke-linecap="round"/>`,
  flower: `<circle cx="0" cy="-2" r="2" fill="#fff8d8"/><circle cx="5" cy="0" r="1.7" fill="#ffe36b"/><circle cx="-4" cy="1" r="1.6" fill="#f9f1ff"/>`,
  patch: `<ellipse cx="0" cy="0" rx="26" ry="11" fill="rgba(255,255,220,.18)"/>`,
  dune: `<path d="M-34 0 Q-12 -16 6 -5 Q18 -12 34 0 Z" fill="#e3c88a"/><path d="M-34 0 Q-12 -16 6 -5" fill="none" stroke="#fbf0cf" stroke-width="2.2"/><path d="M-20 -2 Q-8 -8 2 -3 M8 -3 Q16 -7 24 -2" stroke="#cfae6a" stroke-width="1.2" fill="none"/>`,
  cactus: `<ellipse cx="1" cy="1" rx="8" ry="2.5" fill="rgba(0,0,0,.22)"/><path d="M-2.5 0 V-20 Q0 -23 2.5 -20 V0 Z M2.5 -10 H7 V-16 M-2.5 -7 H-7 V-12" fill="#5d8f3e" stroke="#3f6a2a" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`,
  nugget: `<path d="M-8 0 L-6 -7 L1 -10 L8 -5 L7 0 Z" fill="#ffd84a" stroke="#946a00" stroke-width="1.4"/><path d="M-4 -6 L0 -8" stroke="#fff6c0" stroke-width="2" stroke-linecap="round"/>`,
  sparkle: `<path d="M0 -8 L1.6 -1.6 L8 0 L1.6 1.6 L0 8 L-1.6 1.6 L-8 0 L-1.6 -1.6 Z" fill="#fffbe0"/>`,
  cloud: `<g fill="rgba(255,255,255,.92)"><circle cx="-12" cy="-4" r="10"/><circle cx="2" cy="-10" r="13"/><circle cx="15" cy="-3" r="9"/><rect x="-22" y="-4" width="46" height="9" rx="4.5"/></g><path d="M-20 4 H22" stroke="rgba(150,165,180,.5)" stroke-width="2"/>`,
  palm: `<ellipse cx="6" cy="2" rx="16" ry="4" fill="rgba(0,0,0,.2)"/><path d="M0 0 Q2 -24 10 -44" stroke="#7a5230" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M0 0 Q2 -24 10 -44" stroke="#a87444" stroke-width="2" fill="none" stroke-dasharray="3 3"/>
    <g fill="#2f8a3a"><path d="M10 -44 Q-8 -50 -18 -38 Q-4 -44 10 -42 Z"/><path d="M10 -44 Q28 -52 36 -38 Q22 -45 10 -42 Z"/><path d="M10 -44 Q0 -62 -10 -62 Q2 -54 9 -44 Z"/><path d="M10 -44 Q22 -62 32 -58 Q20 -54 11 -44 Z"/><path d="M10 -44 Q6 -32 -4 -24 Q8 -34 11 -43 Z"/></g>
    <g fill="#4cae4a"><path d="M10 -44 Q-6 -48 -14 -40 Q-2 -45 10 -43 Z"/><path d="M10 -44 Q24 -50 32 -40 Q20 -46 10 -43 Z"/></g>`,
  boatdeco: `<ellipse cx="0" cy="2" rx="18" ry="3.5" fill="rgba(10,40,70,.35)"/><path d="M-16 -2 L16 -2 L11 5 L-11 5 Z" fill="#8a5a2f" stroke="#2a1608" stroke-width="1.4"/><path d="M0 -2 L0 -26" stroke="#4a2e16" stroke-width="2"/><path d="M2 -24 Q14 -14 11 -4 L2 -4 Z" fill="#fbf6e8" stroke="#2a1608" stroke-width="1.2"/>`,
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
  const an = RES_ARTNAME[k];
  if (an && hasArt(an)) return `<img class="ricon" src="${artUrl(an)}" width="${size}" height="${size}" alt="" draggable="false">`;
  return `<svg class="ricon" width="${size}" height="${size}" viewBox="-20 -20 40 40" aria-hidden="true">${RES_ART[k] || ''}</svg>`;
}
export function pieceIcon(k, color = '#c8352b', size = 30) {
  const an = ['road', 'ship', 'village', 'town', 'camel', 'warden'].includes(k) ? `${k === 'warden' ? 'warden_active' : k}_${colorId(color)}`
    : k === 'coin' ? 'res_coin' : k === 'card' ? 'card_back' : k === 'realm' ? 'btn_realm' : k === 'trade' ? 'btn_trade' : k === 'sail' ? 'btn_sail' : k === 'hall' ? 'hall_guard' : null;
  if (an && hasArt(an)) return `<img class="picon" src="${artUrl(an)}" width="${size}" height="${size}" alt="" draggable="false">`;
  const body = k === 'road' ? `<g transform="rotate(-20)">${roadShape(-17, 17, color)}</g>`
    : k === 'ship' ? `<g transform="translate(0 10) scale(.9)">${boat(color)}</g>`
    : k === 'village' ? `<g transform="translate(0 6) scale(1.1)">${house(color)}</g>`
    : k === 'town' ? `<g transform="translate(0 7) scale(.95)">${townShape(color)}</g>`
    : k === 'camel' ? `<g transform="translate(-2 0) scale(.95)">${camel(color)}</g>`
    : k === 'coin' ? `<g><circle r="14" fill="#f4c542" stroke="#8a5a10" stroke-width="2.4"/><circle r="10" fill="none" stroke="#c9961f" stroke-width="1.6"/><text y="5" text-anchor="middle" font-size="14" font-weight="900" fill="#8a5a10" font-family="Georgia,serif">c</text></g>`
    : k === 'warden' ? `<g transform="translate(0 1) scale(1.05)">${wardenShape(color, 1, true)}</g>`
    : k === 'hall' ? `<g><path d="M-16 -4 L0 -16 L16 -4 Z" fill="#c9a56a" stroke="#4a2e16" stroke-width="1.8" stroke-linejoin="round"/><rect x="-14" y="-4" width="28" height="3" fill="#e8d3a4" stroke="#4a2e16" stroke-width="1.2"/>${[-10, -3.5, 3.5, 10].map(x => `<rect x="${x - 1.8}" y="-1" width="3.6" height="13" fill="#f3e6c4" stroke="#4a2e16" stroke-width="1"/>`).join('')}<rect x="-16" y="12" width="32" height="4" fill="#c9a56a" stroke="#4a2e16" stroke-width="1.4"/></g>`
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
// Caravan camel with a saddle blanket in the sender's color.
export function camel(color) {
  return `<ellipse cx="0" cy="14" rx="17" ry="4" fill="rgba(0,0,0,.3)"/>
    <g stroke="#4a2e16" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
    <path d="M-10 2 L-11 14 M-5 3 L-5 14 M6 3 L6 14 M10 2 L11 14" stroke-width="3"/>
    <path d="M-14 -1 Q-14 -9 -8 -10 Q-4 -18 1 -10 Q4 -15 8 -9 Q12 -6 12 0 Q12 5 4 5 L-9 5 Q-14 5 -14 -1 Z" fill="#d6a865"/>
    <path d="M10 -3 Q15 -6 15 -14 L20 -16 Q23 -14 20 -12 L18 -11 Q18 -3 13 1 Z" fill="#d6a865"/>
    <path d="M-5 -9 Q-1 -13 3 -9 L4 -2 L-6 -2 Z" fill="${color}"/></g>
    <circle cx="19" cy="-14.5" r="1" fill="#1a0f06"/>`;
}
// Warden: a helmeted guard with a kite shield. Rank = chevrons on the shield; rallied = lit torch and gold rim.
export function wardenShape(color, rank = 1, active = false) {
  const d = shade(color, -0.35), hl = shade(color, 0.35);
  const chev = [0, 1, 2].slice(0, rank).map(i => `<path d="M-5 ${-1 + i * 5} L0 ${3 + i * 5} L5 ${-1 + i * 5}" fill="none" stroke="#ffe9a8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  return `<ellipse cx="0" cy="13" rx="15" ry="4.5" fill="rgba(0,0,0,.3)"/>
    ${active ? `<circle cx="0" cy="-2" r="20" fill="rgba(255,214,90,.28)" stroke="#ffd65a" stroke-width="2.5"/>` : ''}
    <path d="M-9 12 L-7 -6 L7 -6 L9 12 Z" fill="${d}" stroke="#1a0f06" stroke-width="1.6" stroke-linejoin="round"/>
    <circle cx="0" cy="-11" r="6.5" fill="#f0c9a0" stroke="#1a0f06" stroke-width="1.5"/>
    <path d="M-7.5 -12 Q0 -22 7.5 -12 Z" fill="#9aa3ad" stroke="#1a0f06" stroke-width="1.4"/>
    ${active ? `<path d="M11 10 L11 -14" stroke="#5a3d1c" stroke-width="2.4"/><path d="M11 -14 q-4 -6 0 -10 q4 4 0 10" fill="#ff9a2a" stroke="#c4501a" stroke-width="1"/>` : `<path d="M11 10 L11 -12" stroke="#7a6a58" stroke-width="2.4"/>`}
    <path d="M-10 -5 L10 -5 L10 5 Q10 13 0 17 Q-10 13 -10 5 Z" fill="${active ? color : shade(color, -0.15)}" stroke="${active ? '#ffd65a' : '#1a0f06'}" stroke-width="${active ? 2.4 : 1.8}" stroke-linejoin="round"/>
    <path d="M-8 -3 L-8 4" stroke="${hl}" stroke-width="1.6" stroke-linecap="round"/>
    ${chev}`;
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
const atImg = (x, y, inner, cls = '', c = null) => `<g class="${cls}" style="transform-origin:${x}px ${y}px"${c ? ` filter="url(#f-p${LIGHT_PIECE.has(colorId(c)) ? 'd' : 'l'})"` : ''}>${inner}</g>`;
const LIGHT_PIECE = new Set(['white', 'orange']); // light pieces get a dark outline, dark ones a light outline
const village = (x, y, c, cls) => hasArt('village_' + colorId(c)) ? atImg(x, y, artImg('village_' + colorId(c), x, y + 19, 66), cls, c) : at(x, y, house(c), cls, 1.55);
const town = (x, y, c, cls) => hasArt('town_' + colorId(c)) ? atImg(x, y, artImg('town_' + colorId(c), x, y + 22, 86), cls, c) : at(x, y, townShape(c), cls, 1.6);
const ship = (x, y, c, cls) => hasArt('ship_' + colorId(c)) ? atImg(x, y, artImg('ship_' + colorId(c), x, y + 26, 72), cls) : at(x, y + 10, boat(c), cls, 1.2);
// Palisade: a ring of sharpened stakes around a town (Wardens & Raiders)
function palisade(x, y) {
  let o = `<g pointer-events="none"><ellipse cx="${x}" cy="${y + 14}" rx="50" ry="22" fill="rgba(0,0,0,.25)"/>`;
  const n = 18, back = [], front = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, px = x + Math.cos(a) * 46, py = y + 10 + Math.sin(a) * 20, h = 22;
    const stake = `<path d="M${(px - 4).toFixed(1)} ${py.toFixed(1)} V${(py - h).toFixed(1)} L${px.toFixed(1)} ${(py - h - 7).toFixed(1)} L${(px + 4).toFixed(1)} ${(py - h).toFixed(1)} V${py.toFixed(1)} Z" fill="${Math.sin(a) > 0 ? '#9a6a38' : '#7a5028'}" stroke="#2a1608" stroke-width="1.6" stroke-linejoin="round"/>`;
    (Math.sin(a) > 0 ? front : back).push([py, stake]);
  }
  o += back.sort((a, b) => a[0] - b[0]).map(q => q[1]).join('');
  o += `<path d="M${x - 46} ${y - 2} Q${x} ${y - 22} ${x + 46} ${y - 2}" fill="none" stroke="#5a3a1c" stroke-width="3"/>`;
  return { back: o + '</g>', front: `<g pointer-events="none">${front.sort((a, b) => a[0] - b[0]).map(q => q[1]).join('')}<path d="M${x - 46} ${y + 2} Q${x} ${y + 26} ${x + 46} ${y + 2}" fill="none" stroke="#5a3a1c" stroke-width="3"/></g>` };
}
function banditSvg(x, y) {
  if (hasArt('bandit')) return `<g data-i="bandit">${artImg('bandit', x, y + 40, 92)}</g>`;
  return `<g transform="translate(${x} ${y})" filter="url(#f-soft)" data-i="bandit">
    <ellipse cx="0" cy="27" rx="16" ry="5" fill="rgba(0,0,0,.3)"/>
    <path d="M-15 27 Q-17 3 -8 -6 L8 -6 Q17 3 15 27 Z" fill="#2a2726" stroke="#000" stroke-width="1.8"/>
    <path d="M-10 24 Q-12 6 -6 -2" stroke="#555" stroke-width="2.5" fill="none"/>
    <circle cx="0" cy="-14" r="10.5" fill="#2a2726" stroke="#000" stroke-width="1.8"/><circle cx="-3" cy="-17" r="3" fill="#555"/>
  </g>`;
}
const raiderSvg = (x, y) => hasArt('sea_raider') ? `<g data-i="raider">${artImg('sea_raider', x, y + 46, 122)}</g>` : `<g transform="translate(${x} ${y + 14}) scale(1.5)" filter="url(#f-soft)" pointer-events="none">${boat('#9b1c1c', true)}<circle cx="7" cy="-21" r="3" fill="#e8e0d0"/></g>`;

// ---------- paper/ground texture (made once, in the browser) ----------
let TEX = null;
function texture() {
  if (TEX !== null) return TEX;
  if (hasArt('land_texture')) return (TEX = artUrl('land_texture'));
  TEX = '';
  try {
    const n = 160, c = document.createElement('canvas'); c.width = c.height = n;
    const x = c.getContext('2d');
    const small = document.createElement('canvas'); small.width = small.height = 20;
    const sx = small.getContext('2d'), id = sx.createImageData(20, 20);
    for (let i = 0; i < id.data.length; i += 4) { const v = 90 + Math.random() * 80; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    sx.putImageData(id, 0, 0);
    x.imageSmoothingEnabled = true; x.drawImage(small, 0, 0, n, n);
    const fine = x.getImageData(0, 0, n, n);
    for (let i = 0; i < fine.data.length; i += 4) { const d = (Math.random() - 0.5) * 70; fine.data[i] += d; fine.data[i + 1] += d; fine.data[i + 2] += d; }
    x.putImageData(fine, 0, 0);
    TEX = c.toDataURL('image/png');
  } catch (e) { TEX = ''; }
  return TEX;
}

// ---------- defs ----------
const FR = 'filterUnits="userSpaceOnUse" x="-5000" y="-5000" width="10000" height="10000"';
function defs() {
  return `<defs>
  ${Object.entries(GROUND).map(([k, c]) => `<radialGradient id="g-${k}" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></radialGradient>`).join('')}
  <radialGradient id="g-token" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#ecdcb4"/></radialGradient>
  ${Object.entries(ART).map(([k, v]) => `<g id="a-${k}">${v}</g>`).join('')}
  ${hasArt('ocean_tile') ? `<pattern id="p-ocean" width="420" height="420" patternUnits="userSpaceOnUse"><image href="${artUrl('ocean_tile')}" width="420" height="420"/></pattern>` : ''}
  ${hasArt('table_wood') ? `<pattern id="p-wood" width="300" height="300" patternUnits="userSpaceOnUse"><image href="${artUrl('table_wood')}" width="300" height="300"/></pattern>
  <radialGradient id="g-vignette" cx="50%" cy="50%" r="65%"><stop offset=".55" stop-color="rgba(0,0,0,0)"/><stop offset="1" stop-color="rgba(0,0,0,.45)"/></radialGradient>` : ''}
  ${hasArt('beach_rim') ? `<pattern id="p-beach" width="260" height="260" patternUnits="userSpaceOnUse"><image href="${artUrl('beach_rim')}" width="260" height="260"/></pattern>` : ''}
  <clipPath id="hexclip2"><polygon points="${hexPoints(0, 0, S * 1.012)}"/></clipPath>
  <clipPath id="hexclip"><polygon points="${hexPoints(0, 0, S * 0.995)}"/></clipPath>
  <linearGradient id="bevel" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="rgba(255,255,230,.26)"/><stop offset=".45" stop-color="rgba(255,255,230,0)"/><stop offset=".6" stop-color="rgba(0,0,0,0)"/><stop offset="1" stop-color="rgba(40,25,5,.16)"/></linearGradient>
  <radialGradient id="g-sea-deep" cx="50%" cy="50%" r="70%"><stop offset="0" stop-color="#2a8fbf"/><stop offset="1" stop-color="#11507f"/></radialGradient>
  <pattern id="p-wave" width="120" height="70" patternUnits="userSpaceOnUse"><path d="M6 20 q14 -8 28 0 M64 52 q14 -8 28 0 M90 14 q10 -6 20 0 M24 58 q10 -6 20 0" fill="none" stroke="rgba(220,245,255,.16)" stroke-width="2.5" stroke-linecap="round"/></pattern>
  ${texture() ? `<pattern id="p-tex" width="160" height="160" patternUnits="userSpaceOnUse"><image href="${texture()}" width="160" height="160"/></pattern>` : ''}
  <filter id="f-shadow" ${FR}><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-opacity=".5"/></filter>
  ${['l', 'd'].map(k => `<filter id="f-p${k}" x="-25%" y="-25%" width="150%" height="150%" color-interpolation-filters="sRGB">
    <feMorphology in="SourceAlpha" operator="dilate" radius="3" result="dil"/>
    <feFlood flood-color="${k === 'l' ? '#fff3d2' : '#1a120a'}" flood-opacity="${k === 'l' ? '.85' : '.9'}"/><feComposite in2="dil" operator="in" result="ol"/>
    <feGaussianBlur in="dil" stdDeviation="2.2" result="bl"/><feOffset in="bl" dx="2" dy="5" result="of"/>
    <feFlood flood-color="#000" flood-opacity=".6"/><feComposite in2="of" operator="in" result="sh"/>
    <feMerge><feMergeNode in="sh"/><feMergeNode in="ol"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`).join('')}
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
    const x = Math.cos(a) * d, y = Math.sin(a) * d * 1.02 + 0.04;
    if (Math.abs(x) > 0.86 || Math.abs(y) > 0.95) continue;
    if (Math.abs(x) * 0.5 + Math.abs(y) * 0.866 > 0.86) continue; // keep inside the hex
    if (pts.some(p => Math.hypot(p[0] - x, p[1] - y) < minD)) continue;
    pts.push([x, y, r()]);
  }
  return pts.sort((a, b) => a[1] - b[1]);
}
function decoration(terrain, seed) {
  const key = terrain + seed + (FLAT ? 'f' : '');
  if (decoCache.has(key)) return decoCache.get(key);
  const use = (id, x, y, s = 1, flip = false) => `<use href="#a-${id}" transform="translate(${(x * S).toFixed(1)} ${(y * S).toFixed(1)}) scale(${flip ? -s : s} ${s})"/>`;
  const r = rng(seed * 7 + 3);
  let o = '';
  if (terrain === 'forest') {
    for (const [x, y] of slots(seed + 11, 5, 0.3, 0.3, 0.9)) o += use('patch', x, y, 1.1);
    for (const [x, y, q] of slots(seed, 24, 0.155, 0.4, 0.98)) o += use(q < 0.15 ? 'bush' : 'tree', x, y + 0.1, 0.78 + q * 0.32, q > 0.5);
  } else if (terrain === 'pasture') {
    for (const [x, y] of slots(seed + 11, 5, 0.35, 0.2, 0.9)) o += use('patch', x, y, 1.2);
    for (const [x, y] of slots(seed + 7, 14, 0.14, 0.38, 0.95)) o += use(r() < 0.3 ? 'flower' : 'tuft', x, y, 1.1);
    o += use('bush', -0.62, -0.3, 0.85) + use('bush', 0.66, 0.42, 0.75, true);
    for (const [x, y, q] of slots(seed, 5, 0.3, 0.46, 0.8)) o += use('sheep', x, y + 0.08, 1.05 + q * 0.25, q > 0.5);
  } else if (terrain === 'fields') {
    // crop rows
    for (let i = -6; i <= 6; i++) o += `<path d="M${-1.1 * S} ${(i * 0.17 - 0.3) * S} L${1.1 * S} ${(i * 0.17 + 0.25) * S}" stroke="rgba(150,100,10,.25)" stroke-width="5"/><path d="M${-1.1 * S} ${(i * 0.17 - 0.33) * S} L${1.1 * S} ${(i * 0.17 + 0.22) * S}" stroke="rgba(255,240,170,.3)" stroke-width="2"/>`;
    for (const [x, y, q] of slots(seed, 7, 0.32, 0.46, 0.9)) o += q < 0.3 ? use('wheat', x, y + 0.12, 1.2, q > 0.15) : use('bale', x - 0.06, y + 0.1, 1.05 + q * 0.25, q > 0.75);
  } else if (terrain === 'mountains') {
    o += use('peak2', -0.55, -0.35, 1.3) + use('peak2', 0.6, -0.3, 1.2, true);
    const sp = slots(seed, 4, 0.5, 0.5, 0.8);
    for (const [x, y, q] of sp) o += use('peak', x, y + 0.18, 0.95 + q * 0.3, q > 0.5);
    for (const [x, y] of slots(seed + 3, 4, 0.25, 0.45, 0.95)) o += use('rock', x, y + 0.1, 1);
  } else if (terrain === 'hills') {
    for (const [x, y] of slots(seed + 9, 8, 0.2, 0.42, 0.95)) o += use('tuft', x, y, 1);
    const sp = slots(seed, 2, 0.75, 0.52, 0.66);
    for (const [x, y, q] of sp) o += use('pit', x, y + 0.04, 0.95 + q * 0.15);
    for (const [x, y, q] of slots(seed + 5, 3, 0.35, 0.5, 0.9)) o += use(q < 0.4 ? 'log' : 'bricks', x, y + 0.08, 1.1);
  } else if (terrain === 'desert') {
    for (const [x, y, q] of slots(seed, 5, 0.42, 0.2, 0.9)) o += use('dune', x, y + 0.1, 1 + q * 0.4, q > 0.5);
    for (const [x, y] of slots(seed + 4, 2, 0.5, 0.45, 0.8)) o += use('cactus', x, y + 0.08, 1.2);
    for (const [x, y] of slots(seed + 8, 3, 0.4, 0.45, 0.9)) o += use('rock', x, y + 0.06, 0.8);
  } else if (terrain === 'gold') {
    o += `<path d="M${-1 * S} ${-0.2 * S} C ${-0.3 * S} ${-0.55 * S}, ${-0.1 * S} ${0.5 * S}, ${1 * S} ${0.22 * S}" stroke="#2f8fc4" stroke-width="18" fill="none" stroke-linecap="round"/>
      <path d="M${-1 * S} ${-0.2 * S} C ${-0.3 * S} ${-0.55 * S}, ${-0.1 * S} ${0.5 * S}, ${1 * S} ${0.22 * S}" stroke="#7fd0f5" stroke-width="9" fill="none"/>
      <path d="M${-1 * S} ${-0.2 * S} C ${-0.3 * S} ${-0.55 * S}, ${-0.1 * S} ${0.5 * S}, ${1 * S} ${0.22 * S}" stroke="#e8f8ff" stroke-width="2" fill="none" stroke-dasharray="6 12"/>`;
    for (const [x, y, q] of slots(seed, 7, 0.24, 0.45, 0.9)) o += use('nugget', x, y, 1.1 + q * 0.6, q > 0.5);
    for (const [x, y] of slots(seed + 2, 5, 0.3, 0.42, 0.9)) o += use('sparkle', x, y - 0.1, 1);
  } else if (terrain === 'fog') {
    for (const [x, y, q] of slots(seed, 6, 0.36, 0.1, 0.9)) o += use('cloud', x, y, 1 + q * 0.5, q > 0.5);
  }
  decoCache.set(key, o);
  return o;
}

// ---------- geometry ----------
// The board frame: one hexagon (sides parallel to the tile corners' directions) around every hex, like a printed sea frame.
const FRAME_PAD = 0, FRAME_EDGE = 42;
// Boards with no sea tiles (Classic) get one ring of open-water hexes around the land, so the frame holds whole hexes only.
const ringCache = new WeakMap();
function seaHexes(board) {
  const key = board.hexes, hit = ringCache.get(key);
  if (hit && hit.flat === FLAT) return hit.list;
  let list = [];
  if (!board.hexes.some(h => h.terrain === 'sea')) {
    const have = new Set(board.hexes.map(h => `${Math.round(h.x * 10)},${Math.round(h.y * 10)}`)), add = new Map(), R3 = Math.sqrt(3);
    for (const h of board.hexes) for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 180) * (60 * k + (FLAT ? 30 : 0)), x = h.x + R3 * Math.cos(a), y = h.y + R3 * Math.sin(a), id = `${Math.round(x * 10)},${Math.round(y * 10)}`;
      if (!have.has(id) && !add.has(id)) add.set(id, { x, y, terrain: 'sea', ring: true });
    }
    list = [...add.values()];
  }
  ringCache.set(key, { flat: FLAT, list });
  return list;
}
function boardFrame(board, pad = FRAME_PAD) {
  const angs = [0, 1, 2, 3, 4, 5].map(k => (Math.PI / 180) * (60 * k - (FLAT ? 0 : 90)));
  const ns = angs.map(a => [Math.cos(a), Math.sin(a)]);
  const all = board.hexes.concat(seaHexes(board));
  const d = ns.map(n => Math.max(...all.flatMap(h => angs.map(a => { const x = h.x * S + S * Math.cos(a), y = h.y * S + S * Math.sin(a); return x * n[0] + y * n[1]; }))) + pad);
  // rotate normals by 30 degrees: corner k of the frame sits between edges k and k+1
  const pts = [];
  for (let k = 0; k < 6; k++) {
    const [a1, b1] = ns[k], [a2, b2] = ns[(k + 1) % 6], det = a1 * b2 - a2 * b1;
    pts.push([(d[k] * b2 - d[(k + 1) % 6] * b1) / det, (a1 * d[(k + 1) % 6] - a2 * d[k]) / det]);
  }
  return pts;
}
export function boardBounds(board) {
  // Classic: frame the island itself and let the outer ring of sea run under the panels, like a real board filling the view.
  if (!board.hexes.some(h => h.terrain === 'sea')) {
    const xs = [], ys = [];
    for (const h of board.hexes) for (let k = 0; k < 6; k++) { const a = (Math.PI / 180) * (60 * k - (FLAT ? 0 : 90)); xs.push(h.x * S + S * Math.cos(a)); ys.push(h.y * S + S * Math.sin(a)); }
    const pad = 46, x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
    return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
  }
  const pts = boardFrame(board, 26);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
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

// convex hull of every hex corner: the outline of the framed board
// fit the board into the free screen area between the side panels
function fitBox(bb, fit) {
  if (!fit || !fit.W || !fit.H) return [bb.x, bb.y, bb.w, bb.h];
  const fw = Math.max(80, fit.W - fit.L - fit.R), fh = Math.max(80, fit.H - fit.T - fit.B);
  const s = Math.min(fw / bb.w, fh / bb.h);
  return [bb.x - (fit.L + (fw - bb.w * s) / 2) / s, bb.y - (fit.T + (fh - bb.h * s) / 2) / s, fit.W / s, fit.H / s];
}

// distant coastline with palms in the bottom corners of the screen
function scenery(vb, b) {
  const L = Math.min(vb[2], vb[3]) * 0.27;
  const shape = `M${-0.3 * L} ${0.3 * L} L${-0.3 * L} ${-1.05 * L} Q${0.05 * L} ${-1.0 * L} ${0.22 * L} ${-0.72 * L} Q${0.32 * L} ${-0.48 * L} ${0.62 * L} ${-0.36 * L} Q${0.98 * L} ${-0.22 * L} ${1.12 * L} ${0.02 * L} L${1.3 * L} ${0.3 * L} Z`;
  const coast = (cx, cy, flip) => {
    if (hasArt('shore_left')) {
      const [sw, sh] = ARTMAP.shore_left, w = L * 1.7, h = w * sh / sw;
      return `<g transform="translate(${cx} ${cy}) scale(${flip ? -1 : 1} 1)" pointer-events="none" opacity=".7"><image href="${artUrl('shore_left')}" x="${(-0.3 * w).toFixed(1)}" y="${(-h + 0.2 * h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/></g>`;
    }
    const u = (id, x, y, sc, f = false) => `<use href="#a-${id}" transform="translate(${(x * L).toFixed(1)} ${(y * L).toFixed(1)}) scale(${(f ? -1 : 1) * sc} ${sc})"/>`;
    let o = `<g transform="translate(${cx} ${cy}) scale(${flip ? -1 : 1} 1)" pointer-events="none">`;
    o += `<path d="${shape}" fill="#2fa3c4" stroke="#2fa3c4" stroke-width="${L * 0.34}" stroke-linejoin="round" opacity=".28"/>`;
    o += `<path d="${shape}" fill="#7fd6e2" stroke="#7fd6e2" stroke-width="${L * 0.16}" stroke-linejoin="round" opacity=".55"/>`;
    o += `<path d="${shape}" fill="none" stroke="#f4fbff" stroke-width="5" stroke-dasharray="16 10" stroke-linejoin="round" transform="translate(0 0)" opacity=".7" style="transform:scale(1.04);transform-box:fill-box;transform-origin:center"/>`;
    o += `<path d="${shape}" fill="#e7cf92" stroke="#e7cf92" stroke-width="${L * 0.09}" stroke-linejoin="round"/>`;
    o += `<path d="${shape}" fill="#5c9c45" transform="translate(${-0.06 * L} ${0.07 * L})"/>`;
    o += `<path d="${shape}" fill="#4a8a3a" transform="translate(${-0.14 * L} ${0.16 * L})"/>`;
    o += u('palm', 0.5, -0.33, L / 120) + u('palm', 0.78, -0.18, L / 140, true) + u('palm', 0.12, -0.78, L / 130);
    o += u('rock', 0.98, -0.02, L / 70) + u('rock', 0.3, -0.55, L / 90) + u('bush', -0.05, -0.55, L / 80) + u('bush', 0.25, -0.25, L / 70) + u('tree', -0.15, -0.3, L / 75) + u('tree', 0.05, -0.12, L / 70);
    return o + `</g>`;
  };
  const deco = (x, y, sc) => hasArt('sailboat_deco') ? `<g pointer-events="none">${artImg('sailboat_deco', x, y, sc * 70)}</g>` : `<use href="#a-boatdeco" transform="translate(${x} ${y}) scale(${sc})" pointer-events="none"/>`;
  return coast(vb[0], vb[1] + vb[3], false) + coast(vb[0] + vb[2], vb[1] + vb[3], true)
    + deco(vb[0] + vb[2] * 0.62, vb[1] + vb[3] * 0.96, L / 260);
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
  const big = `x="${vb[0] - vb[2]}" y="${vb[1] - vb[3]}" width="${vb[2] * 3}" height="${vb[3] * 3}"`;
  if (hasArt('table_wood')) {
    // The board is a set of hex tiles lying on the table: an outer ring of separate ocean tiles, no straight frame.
    const sea = hasArt('ocean_tile') ? 'p-ocean' : 'g-sea-deep';
    const hexes = (r, attrs, list = b.hexes.concat(seaHexes(b))) => list.map(h => `<polygon points="${hexPoints(h.x * S, h.y * S, S * r)}" ${attrs}/>`).join('');
    out += `<rect ${big} fill="url(#p-wood)" pointer-events="none"/><rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="url(#g-vignette)" pointer-events="none"/>`;
    out += `<g pointer-events="none" stroke-linejoin="round">
      <g transform="translate(7 16)">${hexes(1.0, 'fill="rgba(0,0,0,.38)" stroke="rgba(0,0,0,.25)" stroke-width="10"')}</g>
      <g>${hexes(1.0, 'fill="#1f4a6e" stroke="#1f4a6e" stroke-width="3"')}</g>
      <g>${hexes(0.955, `fill="url(#${sea})"`)}</g>
      <g>${hexes(0.955, 'fill="rgba(120,190,235,.10)" stroke="rgba(255,255,255,.22)" stroke-width="2.5"')}</g></g>`;
  } else out += `<rect ${big} fill="url(#${hasArt('ocean_tile') ? 'p-ocean' : 'p-wave'})" pointer-events="none"/>`;
  out += `<defs><clipPath id="landclip">${b.hexes.filter(h => isLandT(h.terrain) || h.terrain === 'fog').map(h => `<polygon points="${hexPoints(h.x * S, h.y * S, S * 1.005)}"/>`).join('')}</clipPath></defs>`;
  if (!hasArt('table_wood')) out += scenery(vb, b);
  const seaWork = (ui.shipTargets && ui.shipTargets.length) || (ui.sailFrom && ui.sailFrom.length) || (ui.hexTargets && [...ui.hexTargets].some(id => b.hexes[id] && b.hexes[id].terrain === 'sea')) || (pend && pend.kind === 'ship');
  if (seaWork) out += `<g class="ogrid">${oceanGrid(b, vb)}</g>`;
  const land = b.hexes.filter(h => isLandT(h.terrain) || h.terrain === 'fog');
  // shallows, surf and beach under each island
  const under = (r, fill, sw, op = 1, extra = '') => `<g opacity="${op}" pointer-events="none" ${extra}>${land.map(h => `<polygon points="${hexPoints(h.x * S, h.y * S, S * r)}" fill="${fill}" stroke="${fill}" stroke-width="${sw}" stroke-linejoin="round"/>`).join('')}</g>`;
  out += under(1.5, '#2fa3c4', 40, 0.25) + under(1.34, '#45b9d2', 32, 0.4) + under(1.2, '#7fd6e2', 24, 0.55);
  // keep every ocean tile readable as its own hex: redraw the gaps between sea tiles over the shallows
  if (hasArt('table_wood')) out += `<g pointer-events="none" opacity=".85">${b.hexes.concat(seaHexes(b)).filter(h => h.terrain === 'sea').map(h => `<polygon points="${hexPoints(h.x * S, h.y * S, S * 0.985)}" fill="none" stroke="#1f4a6e" stroke-width="7" stroke-linejoin="round"/>`).join('')}</g>`;
  out += `<g pointer-events="none" opacity=".75">${land.map(h => `<polygon points="${hexPoints(h.x * S, h.y * S, S * 1.2)}" fill="none" stroke="#f4fbff" stroke-width="5" stroke-dasharray="14 9" stroke-linejoin="round"/>`).join('')}</g>`;
  out += under(1.14, '#d9bd7c', 20) + under(1.09, hasArt('beach_rim') ? 'url(#p-beach)' : '#efd99c', 14) + under(1.03, '#f7e8bd', 6);
  // harbors: wooden piers plus a marker
  for (const hb of b.harbors) {
    const e = b.edges[hb.edge];
    // the harbor token sits out on its sea tile (like a real board), with piers running to its two corners
    const mx = (b.vertices[e.v[0]].x + b.vertices[e.v[1]].x) / 2 * S, my = (b.vertices[e.v[0]].y + b.vertices[e.v[1]].y) / 2 * S;
    const hd = Math.hypot(hb.x * S - mx, hb.y * S - my) || 1, reach = S * 0.8;
    const hx = mx + (hb.x * S - mx) / hd * reach, hy = my + (hb.y * S - my) / hd * reach;
    for (const vid of e.v) {
      const v = b.vertices[vid];
      if (hasArt('harbor_pier')) {
        const L = Math.hypot(v.x * S - hx, v.y * S - hy), ang = Math.atan2(v.y * S - hy, v.x * S - hx) * 180 / Math.PI;
        const [pw, ph] = ARTMAP.harbor_pier, th = Math.max(8, L * ph / pw);
        out += `<g transform="translate(${hx.toFixed(1)} ${hy.toFixed(1)}) rotate(${ang.toFixed(1)})" pointer-events="none"><image href="${artUrl('harbor_pier')}" x="0" y="${(-th / 2).toFixed(1)}" width="${L.toFixed(1)}" height="${th.toFixed(1)}" preserveAspectRatio="none"/></g>`;
      } else {
        out += `<line x1="${hx}" y1="${hy}" x2="${v.x * S}" y2="${v.y * S}" stroke="#4a2e16" stroke-width="9" stroke-linecap="round"/>`;
        out += `<line x1="${hx}" y1="${hy}" x2="${v.x * S}" y2="${v.y * S}" stroke="#c8955a" stroke-width="6" stroke-dasharray="7 4"/>`;
      }
    }
    const any = hb.type === 'any';
    out += hasArt('harbor_badge') ? `<g data-i="harbor:${b.harbors.indexOf(hb)}">${artMid('harbor_badge', hx, hy, 84)}` : `<g filter="url(#f-soft)" pointer-events="none"><circle cx="${hx}" cy="${hy}" r="27" fill="#f7ecd0" stroke="#5a3d1c" stroke-width="3"/>`;
    if (any) out += `<text x="${hx}" y="${hy + 10}" text-anchor="middle" font-size="29" font-weight="900" font-family="Georgia,serif" fill="#3a2612">3:1</text>`;
    else out += `${hasArt(RES_ARTNAME[hb.type]) ? artMid(RES_ARTNAME[hb.type], hx, hy - 4, 50) : `<g transform="translate(${hx} ${hy - 3}) scale(1.05)">${RES_ART[hb.type]}</g>`}<text x="${hx}" y="${hy + 41}" text-anchor="middle" font-size="21" font-weight="900" font-family="system-ui,sans-serif" fill="#fff" stroke="#1d2a38" stroke-width="5" paint-order="stroke">2:1</text>`;
    out += `</g>`;
  }
  // tiles
  for (const h of b.hexes) {
    const x = h.x * S, y = h.y * S, t = h.terrain;
    const sel = ui.hexTargets && ui.hexTargets.has(h.id);
    const hot = ui.hotHexes && ui.hotHexes.has(h.id);
    out += `<g data-h="${h.id}" class="${fresh.h.has(h.id) ? 'reveal' : ''}" style="transform-origin:${x}px ${y}px">`;
    if (t === 'sea') {
      out += `<polygon points="${hexPoints(x, y, S)}" fill="rgba(255,255,255,0.001)" stroke="${seaWork ? 'rgba(190,225,255,.16)' : 'none'}" stroke-width="2.5"/>`;
    } else {
      const tn = 'tile_' + (t === 'fog' ? 'mist' : t);
      if (hasArt(tn)) {
        // painted tile, cut to the hex, always upright and unmirrored so the light falls the same way on every tile
        out += `<polygon points="${hexPoints(x, y, S * 1.005)}" fill="url(#g-${t})"/>`;
        out += `<g transform="translate(${x} ${y})" clip-path="url(#hexclip2)"><image href="${artUrl(tn)}" x="-118" y="-118" width="236" height="236" preserveAspectRatio="xMidYMid slice"/></g>`;
      } else {
        out += `<polygon points="${hexPoints(x, y, S * 1.005)}" fill="url(#g-${t})"/>`;
        out += `<g transform="translate(${x} ${y})" clip-path="url(#hexclip)" pointer-events="none">${decoration(t, h.id * 31 + 7)}</g>`;
      }
      out += `<polygon points="${hexPoints(x, y, S * 0.955)}" fill="none" stroke="url(#bevel)" stroke-width="10" stroke-linejoin="round" pointer-events="none"/>`;
      // thin inner border so two neighbouring tiles of the same kind still read as separate hexes
      out += `<polygon points="${hexPoints(x, y, S * 0.99)}" fill="none" stroke="rgba(42,30,18,.35)" stroke-width="1.8" stroke-linejoin="round" pointer-events="none"/>`;
    }
    out += `</g>`;
  }
  // one soft texture pass over all land
  if (texture()) out += `<g clip-path="url(#landclip)" pointer-events="none"><rect x="${vb[0] - vb[2]}" y="${vb[1] - vb[3]}" width="${vb[2] * 3}" height="${vb[3] * 3}" fill="url(#p-tex)" opacity=".13" style="mix-blend-mode:overlay"/></g>`;
  for (const h of b.hexes) {
    const x = h.x * S, y = h.y * S, t = h.terrain;
    const sel = ui.hexTargets && ui.hexTargets.has(h.id);
    const hot = ui.hotHexes && ui.hotHexes.has(h.id);
    if (!hot && !sel && !h.token && t !== 'fog') continue;
    out += `<g pointer-events="none">`;
    if (hot) out += `<polygon class="hotglow" points="${hexPoints(x, y, S * 0.9)}" fill="rgba(255,240,150,.3)" stroke="#ffe066" stroke-width="7" pointer-events="none"/>`;
    if (t === 'fog') out += `<text x="${x}" y="${y + 17}" text-anchor="middle" font-size="50" font-weight="900" font-family="Georgia,serif" fill="rgba(70,85,100,.7)" stroke="#fff" stroke-width="3" paint-order="stroke" pointer-events="none">?</text>`;
    if (h.token) {
      const red = h.token === 6 || h.token === 8, ink = red ? '#c1271d' : '#2a1a0a';
      if (hasArt('token_blank')) out += `<g data-i="hex:${h.id}">${artMid(hot && hasArt('token_hot') ? 'token_hot' : 'token_blank', x + 2, y + 7.5, 80)}`;
      else {
        out += `<g filter="url(#f-soft)" pointer-events="none"><circle cx="${x}" cy="${y + 4}" r="36" fill="${hot ? '#fff3b0' : 'url(#g-token)'}" stroke="${hot ? '#f0b020' : '#9a7a48'}" stroke-width="${hot ? 6 : 2.5}"/>`;
        out += `<circle cx="${x}" cy="${y + 4}" r="31" fill="none" stroke="rgba(150,115,60,.35)" stroke-width="1.5"/>`;
      }
      const ny = hasArt('token_blank') ? 12 : 17, py = hasArt('token_blank') ? 23.5 : 28;
      out += `<text x="${x}" y="${y + ny}" text-anchor="middle" font-size="${red ? 38 : 35}" font-weight="900" font-family="Georgia,'Times New Roman',serif" fill="${ink}">${h.token}</text>`;
      const p = PIPS(h.token);
      for (let i = 0; i < p; i++) out += `<circle cx="${x + (i - (p - 1) / 2) * 6.5}" cy="${y + py}" r="2.6" fill="${ink}"/>`;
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
    const rn = 'road_' + colorId(color);
    if (hasArt(rn)) {
      const [rw, rh] = ARTMAP[rn], L = len * 1.22, th = Math.max(23, L * rh / rw * 1.3);
      return `<g class="${cls}" style="transform-origin:${s.mx}px ${s.my}px" filter="url(#f-p${LIGHT_PIECE.has(colorId(color)) ? 'd' : 'l'})"><g transform="translate(${s.mx.toFixed(1)} ${s.my.toFixed(1)}) rotate(${ang.toFixed(1)})"><image href="${artUrl(rn)}" x="${(-L / 2).toFixed(1)}" y="${(-th / 2).toFixed(1)}" width="${L.toFixed(1)}" height="${th.toFixed(1)}" preserveAspectRatio="none"/></g></g>`;
    }
    // extrusion goes straight down the screen, the bar itself follows the edge
    const d = shade(color, -0.42), hl = shade(color, 0.4);
    const bar = (fill, dy, sw) => `<g transform="translate(${s.mx.toFixed(1)} ${(s.my + dy).toFixed(1)}) rotate(${ang.toFixed(1)})"><rect x="${-len / 2}" y="-6.5" width="${len}" height="13" rx="3" fill="${fill}" stroke="#1a0f06" stroke-width="${sw}"/></g>`;
    return `<g class="${cls}" style="transform-origin:${s.mx}px ${s.my}px"><g filter="url(#f-soft)">${bar(d, 6, 2.2)}${bar(color, 0, 2.4)}
      <g transform="translate(${s.mx.toFixed(1)} ${s.my.toFixed(1)}) rotate(${ang.toFixed(1)})"><path d="M${-len / 2 + 5} -3 H${len / 2 - 5}" stroke="${hl}" stroke-width="2.5" stroke-linecap="round"/></g></g></g>`;
  };
  const shipSvg = (eid, color, cls = '') => { const s = seg(eid); return ship(s.mx, s.my, color, cls); };
  // Rivers & Caravans: river edges, the oasis, and the caravan line
  for (const eid of view.rivers || []) {
    const s0 = seg(eid, -0.04), nx = -(s0.y2 - s0.y1) * 0.12, ny = (s0.x2 - s0.x1) * 0.12;
    const d = `M${s0.x1.toFixed(1)} ${s0.y1.toFixed(1)} Q${(s0.mx + nx).toFixed(1)} ${(s0.my + ny).toFixed(1)} ${s0.x2.toFixed(1)} ${s0.y2.toFixed(1)}`;
    out += `<g pointer-events="none"><path d="${d}" fill="none" stroke="#2f6f9a" stroke-width="20" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#5db8e8" stroke-width="14" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#bfe9ff" stroke-width="3" stroke-linecap="round" stroke-dasharray="6 14" opacity=".8"/></g>`;
    if (view.roads[eid] !== undefined) { const s1 = seg(eid, 0.18); if (hasArt('bridge')) { let ang = s1.ang; if (ang > 90) ang -= 180; if (ang < -90) ang += 180; const L = Math.hypot(s1.x2 - s1.x1, s1.y2 - s1.y1) * 1.3, [bw, bh] = ARTMAP.bridge, th = L * bh / bw; out += `<g pointer-events="none" transform="translate(${s1.mx.toFixed(1)} ${(s1.my + 4).toFixed(1)}) rotate(${ang.toFixed(1)})"><image href="${artUrl('bridge')}" x="${(-L / 2).toFixed(1)}" y="${(-th / 2).toFixed(1)}" width="${L.toFixed(1)}" height="${th.toFixed(1)}" preserveAspectRatio="none"/></g>`; } else  out += `<g pointer-events="none"><line x1="${s1.x1}" y1="${s1.y1 + 4}" x2="${s1.x2}" y2="${s1.y2 + 4}" stroke="#8d8577" stroke-width="24" stroke-linecap="round"/><line x1="${s1.x1}" y1="${s1.y1 + 4}" x2="${s1.x2}" y2="${s1.y2 + 4}" stroke="#bdb4a2" stroke-width="18" stroke-linecap="round" stroke-dasharray="6 3"/></g>`; }
  }
  for (const hm of view.hamlets || []) {
    const v = b.vertices[hm.v], x = v.x * S, y = v.y * S;
    const hot = view.dice && view.dice[0] + view.dice[1] === hm.token;
    if (hasArt('weaver_hamlet')) { out += `<g data-i="hamlet:${hm.v}">${artImg('weaver_hamlet', x, y + 10, 54)}<g transform="translate(${(x + 24).toFixed(1)} ${(y - 40).toFixed(1)}) scale(1.5)"><circle r="9" fill="${hot ? '#fff3b0' : '#f6ecd6'}" stroke="${hot ? '#f0b020' : '#7a5a2a'}" stroke-width="${hot ? 2.6 : 1.6}"/><text y="3.7" text-anchor="middle" font-size="11" font-weight="900" font-family="Georgia,serif" fill="#2a1a0a">${hm.token}</text></g></g>`; continue; }
    out += `<g transform="translate(${x.toFixed(1)} ${(y - 12).toFixed(1)}) scale(1.5)" pointer-events="none">
      <ellipse cx="0" cy="12" rx="18" ry="5" fill="rgba(0,0,0,.28)"/>
      <path d="M-14 11 L-14 -2 L0 -14 L14 -2 L14 11 Z" fill="#e9d2a0" stroke="#4a2e16" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M-17 -1 L0 -17 L17 -1" fill="none" stroke="#a5582a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M-9 0 H9 M-9 4 H9 M-9 8 H9" stroke="#7a4fb0" stroke-width="2.2"/><path d="M-6 -2 V10 M0 -2 V10 M6 -2 V10" stroke="#d0485a" stroke-width="1.6"/>
      <circle cx="16" cy="-14" r="9" fill="${hot ? '#fff3b0' : '#f6ecd6'}" stroke="${hot ? '#f0b020' : '#7a5a2a'}" stroke-width="${hot ? 2.6 : 1.6}"/><text x="16" y="-10.3" text-anchor="middle" font-size="11" font-weight="900" font-family="Georgia,serif" fill="#2a1a0a">${hm.token}</text></g>`;
  }
  for (const f of view.forts || []) {
    const v = b.vertices[f.v], x = v.x * S, y = v.y * S;
    const can = ui.stormable && ui.stormable.includes(f.v);
    const sel = pend && pend.kind === 'fort' && pend.id === f.v;
    if (hasArt('pirate_fort')) { out += `<g ${can ? `data-fort="${f.v}" style="cursor:pointer"` : `data-i="fort:${f.v}"`} class="${sel ? 'ghost' : ''}">${can ? `<circle cx="${x}" cy="${y - 20}" r="36" fill="rgba(255,90,60,.22)" stroke="${sel ? '#fff' : '#ff8a6a'}" stroke-width="4" stroke-dasharray="8 6"/>` : ''}${artImg(f.hits && hasArt('pirate_fort_damaged') ? 'pirate_fort_damaged' : 'pirate_fort', x, y + 8, 62)}</g>`; continue; }
    out += `<g ${can ? `data-fort="${f.v}" style="cursor:pointer"` : 'pointer-events="none"'} class="${sel ? 'ghost' : ''}" transform="translate(${x.toFixed(1)} ${(y - 14).toFixed(1)}) scale(1.6)">
      ${can ? `<circle cx="0" cy="0" r="22" fill="rgba(255,90,60,.22)" stroke="${sel ? '#fff' : '#ff8a6a'}" stroke-width="2.5" stroke-dasharray="5 4"/>` : ''}
      <ellipse cx="0" cy="12" rx="17" ry="5" fill="rgba(0,0,0,.3)"/>
      <path d="M-12 12 L-12 -6 L12 -6 L12 12 Z" fill="#8d8577" stroke="#2b2620" stroke-width="1.6"/>
      <path d="M-13 -6 V-11 H-8 V-7 H-3 V-11 H3 V-7 H8 V-11 H13 V-6 Z" fill="#a69e8f" stroke="#2b2620" stroke-width="1.4"/>
      <path d="M-4 12 V4 Q0 0 4 4 V12 Z" fill="#2b2620"/>
      <path d="M0 -11 V-26" stroke="#2b2620" stroke-width="2"/><path d="M0 -26 L14 -22 L0 -17 Z" fill="#1d1d1d" stroke="#000" stroke-width=".8"/><circle cx="6" cy="-21.5" r="1.8" fill="#fff"/>
      ${f.hits ? `<path d="M-10 -2 L-4 4 M-4 -2 L-10 4" stroke="#ffd65a" stroke-width="2.4" stroke-linecap="round"/>` : ''}</g>`;
  }
  for (const cv of view.castaways || []) {
    const v = b.vertices[cv], x = v.x * S, y = v.y * S;
    if (hasArt('castaway')) { out += `<g class="castaway" data-i="castaway:${cv}">${artImg('castaway', x, y + 12, 60)}<text x="${x}" y="${y - 52}" text-anchor="middle" font-size="20" font-weight="900" font-family="system-ui,sans-serif" fill="#fff" stroke="#7a1a10" stroke-width="4.5" paint-order="stroke">SOS</text></g>`; continue; }
    out += `<g class="castaway" transform="translate(${x.toFixed(1)} ${(y - 10).toFixed(1)}) scale(1.6)" pointer-events="none">
      <ellipse cx="0" cy="12" rx="20" ry="6" fill="rgba(0,0,0,.25)"/>
      <rect x="-17" y="4" width="34" height="8" rx="2" fill="#a8763f" stroke="#4a2e16" stroke-width="1.6"/>
      <path d="M-11 4 V12 M-4 4 V12 M3 4 V12 M10 4 V12" stroke="#6e4a22" stroke-width="1.2"/>
      <path d="M12 4 L12 -26" stroke="#4a2e16" stroke-width="2.4"/>
      <path d="M12 -26 L28 -21 L12 -15 Z" fill="#e83b2e" stroke="#7a1a10" stroke-width="1.2"/>
      <circle cx="-3" cy="-12" r="5" fill="#f0c9a0" stroke="#1a0f06" stroke-width="1.3"/>
      <path d="M-8 4 L-7 -7 L1 -7 L2 4 Z" fill="#f3e6c4" stroke="#1a0f06" stroke-width="1.3"/>
      <path d="M1 -6 L8 -16" stroke="#f0c9a0" stroke-width="2.6" stroke-linecap="round"/>
      <text x="0" y="-30" text-anchor="middle" font-size="13" font-weight="900" font-family="system-ui,sans-serif" fill="#fff" stroke="#7a1a10" stroke-width="3" paint-order="stroke">SOS</text></g>`;
  }
  if (view.oasis !== null && view.oasis !== undefined) {
    const oh = b.hexes[view.oasis], ox = oh.x * S - 34, oy = oh.y * S + 40;
    if (hasArt('oasis')) out += `<g data-i="oasis">${artImg('oasis', ox + 8, oy + 18, 62)}</g>`; else
    out += `<g pointer-events="none"><ellipse cx="${ox}" cy="${oy}" rx="26" ry="11" fill="#3b9ad0" stroke="#e9d9a6" stroke-width="4"/><ellipse cx="${ox - 6}" cy="${oy - 3}" rx="10" ry="3" fill="#bfe9ff" opacity=".7"/>
      <g transform="translate(${ox + 22} ${oy - 4})"><path d="M0 0 Q2 -18 -1 -34" stroke="#7a5230" stroke-width="4" fill="none"/>${[-60, -20, 20, 60, 100].map(a => `<path d="M-1 -34 q${(Math.cos(a * Math.PI / 180) * 18).toFixed(1)} ${(-8 + Math.sin(a * Math.PI / 180) * 8).toFixed(1)} ${(Math.cos(a * Math.PI / 180) * 26).toFixed(1)} ${(4 + Math.sin(a * Math.PI / 180) * 12).toFixed(1)}" stroke="#3f8a2e" stroke-width="5" fill="none" stroke-linecap="round"/>`).join('')}</g></g>`;
  }
  if (view.camels && view.camels.length) {
    for (let i = 0; i < view.camels.length; i++) {
      const eid = view.camels[i], s1 = seg(eid, 0.1);
      out += `<line x1="${s1.x1}" y1="${s1.y1}" x2="${s1.x2}" y2="${s1.y2}" stroke="#8a5a2f" stroke-width="3" stroke-dasharray="3 5" pointer-events="none"/>`;
    }
    for (let i = 0; i < view.camels.length; i++) {
      const eid = view.camels[i], s1 = seg(eid), by = view.camelBy ? view.camelBy[i] : null;
      const cc = by !== null && by !== undefined ? colorOf(by) : '#c8352b';
      out += hasArt('camel_' + colorId(cc)) ? `<g class="${fresh.e.has(eid) ? 'pop' : ''}" style="transform-origin:${s1.mx}px ${s1.my}px" data-i="camel:${i}">${artImg('camel_' + colorId(cc), s1.mx, s1.my + 16, 46)}</g>` : `<g class="${fresh.e.has(eid) ? 'pop' : ''}" transform="translate(${s1.mx.toFixed(1)} ${(s1.my - 4).toFixed(1)})" pointer-events="none">${camel(cc)}</g>`;
    }
  }
  for (const [eid, owner] of Object.entries(view.roads)) out += `<g data-i="road:${eid}">${roadSvg(eid, colorOf(owner), fresh.e.has(+eid) ? 'pop' : '')}</g>`;
  for (const [eid, owner] of Object.entries(view.ships || {})) out += `<g data-i="ship:${eid}">${shipSvg(eid, colorOf(owner), fresh.e.has(+eid) ? 'pop' : '')}</g>`;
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
  if (ui.camelTargets) targetDots(ui.camelTargets, 'camel');
  if (pend && pend.kind === 'camel') { const s1 = seg(pend.id); out += hasArt('camel_' + colorId(ui.myColor)) ? `<g opacity=".75" class="ghost">${artImg('camel_' + colorId(ui.myColor), s1.mx, s1.my + 16, 46)}</g>` : `<g opacity=".75" class="ghost" transform="translate(${s1.mx.toFixed(1)} ${(s1.my - 4).toFixed(1)})">${camel(ui.myColor)}</g>`; }
  if (ui.sailFrom) for (const eid of ui.sailFrom) { const sg = seg(eid); out += `<circle class="spot" cx="${sg.mx}" cy="${sg.my - 10}" r="34" fill="rgba(143,214,255,.25)" stroke="#bfe9ff" stroke-width="4" stroke-dasharray="8 6" pointer-events="none"/><circle data-e="${eid}" data-k="sailfrom" cx="${sg.mx}" cy="${sg.my}" r="34" fill="transparent"/>`; }
  if (ui.sailFromSel != null) { const sg = seg(ui.sailFromSel); out += `<circle cx="${sg.mx}" cy="${sg.my - 10}" r="34" fill="none" stroke="#ffe066" stroke-width="5" pointer-events="none"/>`; }
  // buildings, drawn top to bottom so nearer ones overlap
  const blds = Object.entries(view.buildings).map(([vid, bd]) => [+vid, bd]).sort((p, q) => b.vertices[p[0]].y - b.vertices[q[0]].y);
  for (const [vid, bd] of blds) {
    const v = b.vertices[vid];
    if (pend && pend.kind === 'town' && pend.id === vid) continue;
    const cls = fresh.v.has(vid) ? 'pop' : '';
    const wallGhost = pend && pend.kind === 'wall' && pend.id === vid;
    const pal = bd.wall || wallGhost ? palisade(v.x * S, v.y * S) : null;
    if (pal) out += `<g class="${wallGhost ? 'ghost' : ''}" ${wallGhost ? 'opacity=".8"' : ''}>${pal.back}</g>`;
    out += `<g data-i="${bd.type}:${vid}">${bd.type === 'town' ? town(v.x * S, v.y * S, colorOf(bd.owner), cls) : village(v.x * S, v.y * S, colorOf(bd.owner), cls)}</g>`;
    if (pal) out += `<g ${wallGhost ? 'opacity=".8"' : ''}>${pal.front}</g>`;
    if (bd.metro) { const mc = { market: '#d9a520', guard: '#2f6fc9', scholar: '#3d9b48' }[bd.metro]; const mx = v.x * S + 26, my = v.y * S - 58;
      out += `<g data-i="${bd.type}:${vid}"><line x1="${mx}" y1="${my}" x2="${mx}" y2="${my + 44}" stroke="#3a2a18" stroke-width="4"/><path d="M${mx} ${my} L${mx + 30} ${my + 8} L${mx} ${my + 18} Z" fill="${mc}" stroke="#fff" stroke-width="2"/><circle cx="${mx}" cy="${my}" r="4" fill="#f2c14e"/></g>`; }
  }
  if (view.merchant) { const mh = b.hexes[view.merchant.hex]; const mx = mh.x * S - 58, my = mh.y * S - 30, mc = colorOf(view.merchant.pid);
    out += `<g data-i="trader" filter="url(#f-soft)"><ellipse cx="${mx}" cy="${my + 34}" rx="20" ry="7" fill="rgba(0,0,0,.35)"/><path d="M${mx - 16} ${my + 34} Q${mx - 18} ${my + 4} ${mx} ${my + 2} Q${mx + 18} ${my + 4} ${mx + 16} ${my + 34} Z" fill="${mc}" stroke="#2a1d10" stroke-width="2.5"/><circle cx="${mx}" cy="${my - 8}" r="11" fill="#e9c9a0" stroke="#2a1d10" stroke-width="2.5"/><path d="M${mx - 13} ${my - 12} Q${mx} ${my - 30} ${mx + 13} ${my - 12} Z" fill="#6b3f1d" stroke="#2a1d10" stroke-width="2"/><rect x="${mx + 8}" y="${my + 12}" width="14" height="11" rx="2" fill="#c9961f" stroke="#2a1d10" stroke-width="2"/></g>`; }
  // wardens
  const wd = Object.entries(view.wardens || {}).map(([vid, w]) => [+vid, w]).sort((p, q) => b.vertices[p[0]].y - b.vertices[q[0]].y);
  for (const [vid, w] of wd) {
    const v = b.vertices[vid];
    const cls = fresh.v.has(vid) ? 'pop' : '';
    const wn = (w.active ? 'warden_active_' : 'warden_') + colorId(colorOf(w.owner));
    if (hasArt(wn)) {
      const mine = ui.myWardens && ui.myWardens.has(vid), x = v.x * S, y = v.y * S;
      out += `<g class="${cls}" style="transform-origin:${x}px ${y}px${mine ? ';cursor:pointer' : ''}" ${mine ? `data-wv="${vid}"` : `data-i="warden:${vid}"`}>${w.active ? `<ellipse cx="${x}" cy="${y + 12}" rx="26" ry="9" fill="rgba(255,214,90,.45)" stroke="#ffd65a" stroke-width="2.5"/>` : ''}${artImg(wn, x, y + 16, 70)}${w.rank > 1 ? `<g transform="translate(${x + 18} ${y - 36})"><circle r="10" fill="#2a1a0a" stroke="#ffd65a" stroke-width="2"/><text y="4.5" text-anchor="middle" font-size="13" font-weight="900" fill="#ffe9a8" font-family="system-ui,sans-serif">${'★'.repeat(1) + w.rank}</text></g>` : ''}${mine ? `<circle cx="${x}" cy="${y - 16}" r="30" fill="transparent"/>` : ''}</g>`;
      continue;
    }
    out += `<g class="${cls}" transform="translate(${v.x * S} ${v.y * S - 8}) scale(1.6)" ${ui.myWardens && ui.myWardens.has(vid) ? `data-wv="${vid}" style="cursor:pointer"` : 'pointer-events="none"'}>${wardenShape(colorOf(w.owner), w.rank, w.active)}${ui.myWardens && ui.myWardens.has(vid) ? '<circle r="22" fill="transparent"/>' : ''}</g>`;
  }
  if (pend && pend.kind === 'warden') {
    const v = b.vertices[pend.id];
    out += hasArt('warden_' + colorId(ui.myColor)) ? `<g opacity=".75" class="ghost">${artImg('warden_' + colorId(ui.myColor), v.x * S, v.y * S + 16, 70)}</g>` : `<g opacity=".75" class="ghost" transform="translate(${v.x * S} ${v.y * S - 8}) scale(1.6)">${wardenShape(ui.myColor, 1, false)}</g>`;
  }
  if (pend && (pend.kind === 'village' || pend.kind === 'town')) {
    const v = b.vertices[pend.id];
    out += `<g opacity=".75" class="ghost">${pend.kind === 'town' ? town(v.x * S, v.y * S, ui.myColor) : village(v.x * S, v.y * S, ui.myColor)}</g>`;
  }
  if (ui.vertexTargets) for (const vid of ui.vertexTargets) {
    if (pend && pend.id === vid && (pend.kind === 'village' || pend.kind === 'town' || pend.kind === 'warden')) continue;
    const v = b.vertices[vid];
    out += `<circle data-v="${vid}" cx="${v.x * S}" cy="${v.y * S}" r="34" fill="transparent"/>`;
    out += `<circle class="ring" cx="${v.x * S}" cy="${v.y * S}" r="22" fill="none" stroke="#fff6c2" stroke-width="4" pointer-events="none"/>`;
    out += `<circle class="spot" cx="${v.x * S}" cy="${v.y * S}" r="11" fill="rgba(255,240,170,.92)" stroke="rgba(74,46,22,.85)" stroke-width="2.5" pointer-events="none"/>`;
    if (v.harbor) out += `<text x="${v.x * S}" y="${v.y * S - 16}" text-anchor="middle" font-size="15" font-weight="900" font-family="system-ui,sans-serif" fill="#fff" stroke="#1d2a38" stroke-width="3.5" paint-order="stroke" pointer-events="none">${v.harbor === 'any' ? '3:1' : '2:1'}</text>`;
  }
  // bandit, raider, and a ghost of where you're moving them
  const bh = b.hexes[view.bandit];
  out += banditSvg(bh.x * S + 60, bh.y * S - 24);
  if (view.raider !== null && view.raider !== undefined) { const rh = b.hexes[view.raider]; out += raiderSvg(rh.x * S, rh.y * S); }
  if (pend && pend.kind === 'bandit') {
    const h = b.hexes[pend.id];
    out += `<polygon points="${hexPoints(h.x * S, h.y * S, S * 0.88)}" fill="rgba(0,0,0,.18)" stroke="#fff" stroke-width="8" pointer-events="none"/>`;
    out += `<g opacity=".75">${h.terrain === 'sea' ? raiderSvg(h.x * S, h.y * S) : banditSvg(h.x * S + 60, h.y * S - 24)}</g>`;
  }
  out += `</g></svg>`;
  return out;
}

// Screen position of a hex (for flying animations).
export function hexCenterOnScreen(hexId) {
  const g = document.querySelector(`#zoomer g[data-h="${hexId}"] polygon`);
  if (!g) return null;
  const r = g.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
}

// ---------- character portraits for the player cards ----------
const PEOPLE = {
  jake: { skin: '#f1c7a1', hair: 'short', hc: '#6b4423' },
  shay: { skin: '#f3cfb0', hair: 'long', hc: '#3a2416' },
  barley: { skin: '#e8b98f', hair: 'short', hc: '#c9a04a', hat: 'straw', beard: true },
  juniper: { skin: '#d9a07a', hair: 'bun', hc: '#7a3b1e', acc: 'flower' },
  copper: { skin: '#c98d68', hair: 'curly', hc: '#b5582a', acc: 'goggles' },
  thistle: { skin: '#f0c4a4', hair: 'short', hc: '#4a3a5a', hat: 'beanie' },
  marlow: { skin: '#a8724f', hair: 'short', hc: '#2a2420', hat: 'captain', beard: true },
  bramble: { skin: '#eebd96', hair: 'long', hc: '#8a5a2a', acc: 'flower' },
  rowan: { skin: '#8d5a3c', hair: 'curly', hc: '#1e1612' },
  clover: { skin: '#f4d2b6', hair: 'bun', hc: '#d8b060', acc: 'flower' },
};
export function portrait(name, color = '#888', bot = false, size = 32) {
  const key = String(name || '').toLowerCase();
  if (hasArt('portrait_' + key)) return `<img class="portrait pimg" src="${artUrl('portrait_' + key)}" width="${size}" height="${size}" alt="" draggable="false" style="--pc:${color};background:${shade(color, 0.45)}">`;
  let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const p = PEOPLE[key] || { skin: ['#f1c7a1', '#d9a07a', '#a8724f', '#8d5a3c', '#f4d2b6'][h % 5], hair: ['short', 'long', 'curly', 'bun'][(h >> 3) % 4], hc: ['#3a2416', '#6b4423', '#c9a04a', '#1e1612', '#b5582a'][(h >> 5) % 5] };
  const bg = shade(color, 0.35);
  let back = '', front = '';
  if (p.hair === 'long') back = `<path d="M-13 -2 Q-15 -16 0 -17 Q15 -16 13 -2 L14 13 L-14 13 Z" fill="${p.hc}"/>`;
  if (p.hair === 'bun') back = `<circle cx="0" cy="-15" r="5.5" fill="${p.hc}"/>`;
  if (p.hair === 'short') front = `<path d="M-10 -5 Q-11 -15 0 -15 Q11 -15 10 -5 Q6 -10 0 -10 Q-5 -10 -10 -5 Z" fill="${p.hc}"/>`;
  if (p.hair === 'long' || p.hair === 'bun') front = `<path d="M-10 -4 Q-10 -14 0 -14 Q10 -14 10 -4 Q4 -9 -2 -8 Q-7 -8 -10 -4 Z" fill="${p.hc}"/>`;
  if (p.hair === 'curly') front = `<g fill="${p.hc}"><circle cx="-7" cy="-9" r="4.5"/><circle cx="-2" cy="-12" r="4.5"/><circle cx="4" cy="-12" r="4.5"/><circle cx="8" cy="-8" r="4"/></g>`;
  let extra = '';
  if (p.beard) extra += `<path d="M-8 3 Q0 13 8 3 Q4 6 0 6 Q-4 6 -8 3 Z" fill="${p.hc}"/>`;
  if (p.hat === 'straw') extra += `<ellipse cx="0" cy="-10" rx="16" ry="4" fill="#e9c46a" stroke="#9c7a2a" stroke-width="1"/><path d="M-8 -10 Q-8 -20 0 -20 Q8 -20 8 -10 Z" fill="#f2d27e" stroke="#9c7a2a" stroke-width="1"/><path d="M-8 -12 H8" stroke="#b8442c" stroke-width="2"/>`;
  if (p.hat === 'beanie') extra += `<path d="M-10 -7 Q-10 -19 0 -19 Q10 -19 10 -7 Z" fill="#6a4c9c"/><rect x="-11" y="-9" width="22" height="4" rx="2" fill="#8a6cc0"/><circle cx="0" cy="-20" r="2.5" fill="#c9b6ea"/>`;
  if (p.hat === 'captain') extra += `<path d="M-12 -8 Q-12 -18 0 -18 Q12 -18 12 -8 Z" fill="#20314f"/><rect x="-13" y="-9" width="26" height="3.5" rx="1.5" fill="#111a2c"/><circle cx="0" cy="-13" r="2" fill="#e8c34a"/>`;
  if (p.acc === 'flower') extra += `<g transform="translate(8 -10)"><circle r="2.2" fill="#ff8fb0"/><circle cx="2.5" cy="1" r="2.2" fill="#ff8fb0"/><circle cx="-1" cy="2.5" r="2.2" fill="#ff8fb0"/><circle cx="0.6" cy="1.1" r="1.3" fill="#ffe36b"/></g>`;
  const eyes = p.acc === 'goggles'
    ? `<g stroke="#4a3a2a" stroke-width="1.4"><circle cx="-4" cy="-2" r="3.2" fill="#9fd8ef"/><circle cx="4" cy="-2" r="3.2" fill="#9fd8ef"/></g><path d="M-10 -3 H-7 M7 -3 H10" stroke="#4a3a2a" stroke-width="1.4"/>`
    : `<circle cx="-4" cy="-2" r="1.4" fill="#2a1a10"/><circle cx="4" cy="-2" r="1.4" fill="#2a1a10"/>`;
  const badge = bot ? `<g transform="translate(12 12)"><circle r="6" fill="#e9f2fb" stroke="#2a3a4a" stroke-width="1.2"/><path d="M-3 -1 h6 v4 h-6 Z M0 -1 v-2.5" fill="#6a8aaa" stroke="#2a3a4a" stroke-width=".9"/><circle cx="0" cy="-3.6" r="1" fill="#2a3a4a"/></g>` : '';
  return `<svg class="portrait" width="${size}" height="${size}" viewBox="-18 -18 36 36" aria-hidden="true">
    <circle r="17" fill="${bg}" stroke="rgba(255,255,255,.85)" stroke-width="1.6"/>
    <clipPath id="pc-${key || 'x'}${h % 997}"><circle r="16.2"/></clipPath>
    <g clip-path="url(#pc-${key || 'x'}${h % 997})">${back}
      <path d="M-12 18 Q-12 8 0 8 Q12 8 12 18 Z" fill="${shade(color, -0.1)}"/>
      <rect x="-3" y="4" width="6" height="6" fill="${p.skin}"/>
      <ellipse cx="0" cy="-2" rx="9.5" ry="10.5" fill="${p.skin}"/>
      ${front}${eyes}<path d="M-3.5 4 Q0 6.5 3.5 4" stroke="#8a3a2a" stroke-width="1.3" fill="none" stroke-linecap="round"/>
      <circle cx="-6.5" cy="2" r="1.8" fill="rgba(230,110,90,.35)"/><circle cx="6.5" cy="2" r="1.8" fill="rgba(230,110,90,.35)"/>${extra}</g>${badge}</svg>`;
}
