// Sound effects (synthesized, no files) and small animations.
let ctx = null;
export const FX = { sound: true };
function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
  if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
  return ctx;
}
// iOS only allows audio after a touch: unlock on the first one
const unlock = () => { const c = ac(); if (c) { const b = c.createBuffer(1, 1, 22050); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } window.removeEventListener('pointerdown', unlock); };
window.addEventListener('pointerdown', unlock);
// iOS suspends ("interrupts") audio when the app goes to the background; wake it on return and on the next touch
export function resumeAudio() {
  if (!ctx) return;
  try { if (ctx.state !== 'running') ctx.resume().catch(() => {}); } catch (e) {}
  window.addEventListener('pointerdown', () => { try { if (ctx.state !== 'running') ctx.resume().catch(() => {}); } catch (e) {} }, { once: true, capture: true });
}

function tone(c, t, f, dur, { type = 'triangle', vol = 0.15, to = null } = {}) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(c, t, dur, { vol = 0.2, f = 2000, q = 1, to = null } = {}) {
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = c.createBufferSource(); s.buffer = buf;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(f, t); bp.Q.value = q;
  if (to) bp.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain(); g.gain.value = vol;
  s.connect(bp).connect(g).connect(c.destination); s.start(t);
}
export function sfx(name) {
  if (!FX.sound) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime + 0.01;
  switch (name) {
    case 'dice': for (let i = 0; i < 7; i++) noise(c, t + i * 0.06 + Math.random() * 0.02, 0.05, { vol: 0.35, f: 1800 + Math.random() * 1500, q: 3 }); tone(c, t + 0.45, 180, 0.08, { type: 'square', vol: 0.05 }); break;
    case 'build': tone(c, t, 150, 0.18, { type: 'sine', vol: 0.35, to: 55 }); noise(c, t, 0.06, { vol: 0.25, f: 900, q: 2 }); break;
    case 'res': tone(c, t, 1046, 0.14, { vol: 0.09 }); tone(c, t + 0.06, 1318, 0.16, { vol: 0.07 }); break;
    case 'card': noise(c, t, 0.22, { vol: 0.25, f: 800, q: 1.5, to: 4000 }); tone(c, t + 0.15, 784, 0.12, { vol: 0.06 }); break;
    case 'turn': tone(c, t, 660, 0.3, { vol: 0.13 }); tone(c, t + 0.13, 880, 0.4, { vol: 0.13 }); break;
    case 'steal': tone(c, t, 520, 0.25, { type: 'sawtooth', vol: 0.06, to: 200 }); break;
    case 'trade': [0, 0.07, 0.14].forEach((d, i) => tone(c, t + d, 1500 + i * 220, 0.09, { type: 'square', vol: 0.04 })); break;
    case 'bonus': [523, 659, 784, 1046].forEach((f, i) => tone(c, t + i * 0.08, f, 0.22, { vol: 0.1 })); break;
    case 'win': [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(c, t + i * 0.13, f, 0.3, { vol: 0.13 })); break;
    case 'seven': tone(c, t, 200, 0.4, { type: 'sawtooth', vol: 0.07, to: 90 }); break;
    case 'bad': tone(c, t, 160, 0.18, { type: 'square', vol: 0.05 }); break;
    case 'tap': tone(c, t, 900, 0.05, { vol: 0.05 }); break;
    case 'reveal': noise(c, t, 0.5, { vol: 0.2, f: 500, q: 0.7, to: 3000 }); tone(c, t + 0.3, 988, 0.3, { vol: 0.08 }); break;
  }
}

const PIPS_DIE = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
export const dieFace = (n, red) => `<div class="die big ${red ? 'r' : ''}">${Array.from({ length: 9 }, (_, i) => PIPS_DIE[n].includes(i + 1) ? '<i></i>' : '<span></span>').join('')}</div>`;

// Big tumbling dice in the middle of the board.
export function rollDice(host, d1, d2, done) {
  if (!host) return done && done();
  host.querySelectorAll('.diceroll').forEach(d => d.remove());
  const el = document.createElement('div');
  el.className = 'diceroll';
  host.appendChild(el);
  let n = 0;
  const tick = () => {
    if (n < 7) {
      el.innerHTML = dieFace(1 + Math.floor(Math.random() * 6), false) + dieFace(1 + Math.floor(Math.random() * 6), true);
      el.style.transform = `translate(-50%,-50%) rotate(${(Math.random() - 0.5) * 30}deg)`;
      n++; setTimeout(tick, 55);
    } else {
      el.innerHTML = dieFace(d1, false) + dieFace(d2, true) + `<div class="sum ${d1 + d2 === 7 ? 'seven' : ''}">${d1 + d2}</div>`;
      el.style.transform = 'translate(-50%,-50%)';
      el.classList.add('land');
      done && done();
      setTimeout(() => el.classList.add('out'), 750);
      setTimeout(() => el.remove(), 1100);
    }
  };
  tick();
}

// Something flies from a point to an element (resource to hand, card to player...).
export function fly(from, toEl, html, delay = 0, onArrive) {
  if (!from || !toEl) return;
  const r = toEl.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'flyer';
  el.innerHTML = html;
  el.style.left = from.x + 'px'; el.style.top = from.y + 'px';
  document.body.appendChild(el);
  setTimeout(() => {
    el.style.transform = `translate(${r.left + r.width / 2 - from.x}px, ${r.top + r.height / 2 - from.y}px) scale(.7)`;
    el.style.opacity = '0.2';
  }, 30 + delay);
  setTimeout(() => { el.remove(); toEl.classList.remove('bump'); void toEl.offsetWidth; toEl.classList.add('bump'); onArrive && onArrive(); }, 800 + delay);
}
export function floatText(toEl, text) {
  if (!toEl) return;
  const r = toEl.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'floattxt';
  el.textContent = text;
  el.style.left = (r.left + r.width / 2) + 'px'; el.style.top = (r.top + r.height / 2) + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1300);
}

// A small "+1" badge that rises from a point on the board (e.g. a producing tile).
export function floatAt(x, y, html, color) {
  if (x == null) return;
  const el = document.createElement('div');
  el.className = 'floattxt badge';
  el.innerHTML = html;
  if (color) el.style.setProperty('--bc', color);
  el.style.left = x + 'px'; el.style.top = y + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1300);
}
