// Peer-to-peer networking via PeerJS (WebRTC). The host phone owns the game; others connect with a code.
const PREFIX = 'hexstead-v1-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export function newCode() {
  let c = '';
  for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return c;
}
// Test hook: ?peer=host:port uses a self-hosted PeerJS signaling server instead of the public one.
const qp = new URLSearchParams(location.search).get('peer');
const custom = qp ? (() => { const [host, port] = qp.split(':'); return { host, port: +port || 9000, path: '/', secure: false }; })() : {};
const peerOpts = { debug: 1, ...custom, config: { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
] } };

export class HostNet {
  constructor(code, { onOpen, onMessage, onClose, onError }) {
    this.code = code; this.conns = new Set(); this.h = { onOpen, onMessage, onClose, onError };
    this.closed = false; this.tries = 0;
    this._start();
  }
  _start() {
    if (this.closed) return;
    const peer = this.peer = new window.Peer(PREFIX + this.code, peerOpts);
    peer.on('open', () => { this.tries = 0; this.h.onOpen && this.h.onOpen(); });
    peer.on('connection', conn => {
      conn.on('open', () => { this.conns.add(conn); });
      conn.on('data', d => this.h.onMessage(conn, d));
      const gone = () => { if (this.conns.delete(conn)) this.h.onClose(conn); };
      conn.on('close', gone); conn.on('error', gone);
      // ICE failure detection
      conn.on('iceStateChanged', s => { if (s === 'failed' || s === 'closed' || s === 'disconnected') setTimeout(() => { if (conn.peerConnection && ['failed', 'closed'].includes(conn.peerConnection.iceConnectionState)) { conn.close(); gone(); } }, 4000); });
    });
    peer.on('disconnected', () => { if (!this.closed && !peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch (e) {} }, 1000); });
    peer.on('error', e => {
      if (e.type === 'unavailable-id') {
        // our old registration may linger for a few seconds after a reload; retry
        peer.destroy();
        if (this.tries++ < 15) setTimeout(() => this._start(), 2000);
        else this.h.onError && this.h.onError('That game code is busy. Try a new game.');
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        if (!peer.destroyed) setTimeout(() => { try { if (peer.disconnected && !peer.destroyed) peer.reconnect(); } catch (_) {} }, 2000);
      } else console.warn('host peer error', e.type, e);
    });
  }
  // back from the background: the signaling socket is often dropped; re-register so guests can reconnect
  revive() {
    if (this.closed) return;
    const p = this.peer;
    if (!p || p.destroyed) { this.tries = 0; this._start(); }
    else if (p.disconnected) { try { p.reconnect(); } catch (e) {} }
  }
  send(conn, msg) { try { if (conn.open) conn.send(msg); } catch (e) { console.warn(e); } }
  close() { this.closed = true; for (const c of this.conns) try { c.close(); } catch (e) {} try { this.peer.destroy(); } catch (e) {} }
}

export class ClientNet {
  constructor(code, hello, { onStatus, onMessage }) {
    this.code = code; this.hello = hello; this.h = { onStatus, onMessage };
    this.closed = false; this.conn = null; this.peer = null; this.retry = null;
    this._visible = () => { if (document.visibilityState === 'visible' && !this.isOpen()) this.reconnectSoon(100); };
    document.addEventListener('visibilitychange', this._visible);
    this._connect();
  }
  isOpen() { return this.conn && this.conn.open; }
  _ensurePeer(cb) {
    if (this.peer && !this.peer.destroyed && !this.peer.disconnected && this.peer.open) return cb();
    if (this.peer && !this.peer.destroyed && this.peer.disconnected) { try { this.peer.reconnect(); } catch (e) {} }
    if (!this.peer || this.peer.destroyed) {
      this.peer = new window.Peer(peerOpts);
      this.peer.on('error', e => {
        if (e.type === 'peer-unavailable') { this.h.onStatus('nohost'); this.reconnectSoon(3000); }
        else if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(e.type)) { this.h.onStatus('offline'); this.reconnectSoon(2500); }
        else console.warn('client peer error', e.type);
      });
      this.peer.on('disconnected', () => { if (!this.closed) this.reconnectSoon(2000); });
    }
    if (this.peer.open) cb(); else this.peer.once('open', cb);
  }
  _connect() {
    if (this.closed) return;
    this.h.onStatus('connecting');
    this._ensurePeer(() => {
      if (this.closed) return;
      if (this.conn) try { this.conn.close(); } catch (e) {}
      const conn = this.conn = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
      const t = setTimeout(() => { if (!conn.open) { try { conn.close(); } catch (e) {} this.reconnectSoon(500); } }, 9000);
      conn.on('open', () => { clearTimeout(t); this.h.onStatus('open'); conn.send(this.hello()); });
      conn.on('data', d => this.h.onMessage(d));
      conn.on('close', () => { if (this.conn === conn) { this.h.onStatus('lost'); this.reconnectSoon(1500); } });
      conn.on('error', () => { if (this.conn === conn) this.reconnectSoon(1500); });
    });
  }
  reconnectSoon(ms) {
    if (this.closed) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this._connect(), ms);
  }
  send(msg) { if (this.isOpen()) { this.conn.send(msg); return true; } this.reconnectSoon(100); return false; }
  close() { this.closed = true; clearTimeout(this.retry); document.removeEventListener('visibilitychange', this._visible); try { this.conn && this.conn.close(); } catch (e) {} try { this.peer && this.peer.destroy(); } catch (e) {} }
}
