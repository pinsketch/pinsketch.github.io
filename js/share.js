/* PinSketch — share links
 * The whole circuit travels inside the link (#c=...), so no server is needed.
 * Format: "1." + base64url(LZW(UTF-8 JSON)). The JSON is { l: level, d: lessonId, c: circuit }
 * with default props and zero rotations left out to keep links short.
 * Anything that arrives from a link or a file goes through sanitizeCircuit() first.
 */
'use strict';

const SHARE_VERSION = '1';
const SHARE_LIMITS = { comps: 1500, wires: 3000, pts: 200, text: 200, code: 60000, coord: 100000 };

/* ---------- LZW over bytes, variable code width (9..16 bits) ---------- */
function lzwCompress(bytes) {
  const out = []; let acc = 0, nb = 0;
  const put = (code, width) => { acc |= code << nb; nb += width; while (nb >= 8) { out.push(acc & 255); acc >>>= 8; nb -= 8; } };
  if (!bytes.length) return new Uint8Array(0);
  let dict = new Map(), next = 256, width = 9;
  let w = String.fromCharCode(bytes[0]);
  const code = s => s.length === 1 ? s.charCodeAt(0) : dict.get(s);
  for (let i = 1; i < bytes.length; i++) {
    const ch = String.fromCharCode(bytes[i]), wc = w + ch;
    if (dict.has(wc)) { w = wc; continue; }
    put(code(w), width);
    if (next < 65536) { dict.set(wc, next++); if (next > (1 << width) && width < 16) width++; }
    w = ch;
  }
  put(code(w), width);
  if (nb > 0) out.push(acc & 255);
  return new Uint8Array(out);
}
function lzwDecompress(data) {
  if (!data.length) return new Uint8Array(0);
  let pos = 0, acc = 0, nb = 0;
  const get = width => { while (nb < width) { if (pos >= data.length) return -1; acc |= data[pos++] << nb; nb += 8; } const v = acc & ((1 << width) - 1); acc >>>= width; nb -= width; return v; };
  const dict = []; for (let i = 0; i < 256; i++) dict.push([i]);
  let width = 9, next = 256;
  let prev = dict[get(width)]; if (!prev) throw new Error('bad data');
  const out = prev.slice();
  for (;;) {
    // the encoder widened its codes after adding entry `next`; mirror that before reading
    if (next < 65536 && next + 1 > (1 << width) && width < 16) width++;
    const k = get(width); if (k < 0) break;
    let entry;
    if (k < dict.length) entry = dict[k];
    else if (k === next && prev) entry = prev.concat(prev[0]);
    else throw new Error('bad data');
    for (const b of entry) out.push(b);
    if (next < 65536) { dict.push(prev.concat(entry[0])); next++; }
    prev = entry;
    if (out.length > 4e6) throw new Error('too large');
  }
  return new Uint8Array(out);
}

/* ---------- bytes <-> base64url, text <-> UTF-8 ---------- */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) s += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) s += B64[n & 63];
  }
  return s;
}
function fromB64url(s) {
  const out = [];
  let acc = 0, nb = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch); if (v < 0) throw new Error('bad character');
    acc = (acc << 6) | v; nb += 6;
    if (nb >= 8) { nb -= 8; out.push((acc >> nb) & 255); }
  }
  return new Uint8Array(out);
}
function utf8(s) { return new TextEncoder().encode(s); }
function fromUtf8(b) { return new TextDecoder().decode(b); }

/* ---------- compact form: drop default props and zero rotations ---------- */
function compactCircuit(json) {
  return {
    comps: json.comps.map(c => {
      const d = PARTS[c.type], o = { id: c.id, type: c.type, x: c.x, y: c.y }, p = {};
      if (c.rot) o.rot = c.rot;
      for (const k in c.props) if (!d || JSON.stringify(c.props[k]) !== JSON.stringify((d.defaults || {})[k])) p[k] = c.props[k];
      if (Object.keys(p).length) o.props = p;
      return o;
    }),
    wires: json.wires.map(w => ({ id: w.id, pts: w.pts, color: w.color })),
  };
}

/* ---------- sanitize untrusted circuit data (links and files) ----------
 * Unknown parts are dropped, numbers must be finite, props take the type of their default,
 * wire colors must be hex colors and ids are renumbered when they are not plain c12 / w34. */
const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;
function cleanNum(v, lim) { v = Number(v); return Number.isFinite(v) ? Math.max(-lim, Math.min(lim, Math.round(v))) : 0; }
function cleanProp(def, v, key) {
  if (typeof def === 'number') { v = Number(v); return Number.isFinite(v) ? v : def; }
  if (typeof def === 'boolean') return !!v;
  if (typeof def === 'string') return typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, key === 'code' ? SHARE_LIMITS.code : SHARE_LIMITS.text) : def;
  if (Array.isArray(def)) return Array.isArray(v) ? def.map((d, i) => cleanProp(d, v[i])) : clone(def);
  return clone(def);
}
function sanitizeCircuit(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.comps)) throw new Error('Not a circuit');
  const L = SHARE_LIMITS, used = new Set(), comps = [], wires = [];
  let seq = 1;
  const id = (want, pfx) => {
    if (typeof want === 'string' && new RegExp('^' + pfx + '\\d{1,7}$').test(want) && !used.has(want)) { used.add(want); return want; }
    let n; do { n = pfx + (100000 + seq++); } while (used.has(n));
    used.add(n); return n;
  };
  for (const o of data.comps.slice(0, L.comps)) {
    if (!o || typeof o.type !== 'string' || !Object.prototype.hasOwnProperty.call(PARTS, o.type)) continue;
    const d = PARTS[o.type], defs = d.defaults || {}, props = {};
    const src = o.props && typeof o.props === 'object' ? o.props : {};
    for (const k in defs) if (Object.prototype.hasOwnProperty.call(src, k)) props[k] = cleanProp(defs[k], src[k], k);
    comps.push({ id: id(o.id, 'c'), type: o.type, x: cleanNum(o.x, L.coord), y: cleanNum(o.y, L.coord), rot: ((cleanNum(o.rot, 3) % 4) + 4) % 4, props });
  }
  for (const o of (Array.isArray(data.wires) ? data.wires : []).slice(0, L.wires)) {
    if (!o || !Array.isArray(o.pts)) continue;
    const pts = o.pts.slice(0, L.pts).filter(p => Array.isArray(p) && p.length >= 2).map(p => [cleanNum(p[0], L.coord), cleanNum(p[1], L.coord)]);
    if (pts.length < 2) continue;
    wires.push({ id: id(o.id, 'w'), pts, color: typeof o.color === 'string' && HEX_COLOR.test(o.color) ? o.color : '#2563eb' });
  }
  return { comps, wires };
}

/* ---------- links ---------- */
function encodeShare(level, json, lessonId) {
  const payload = JSON.stringify({ l: level, d: lessonId || null, c: compactCircuit(json) });
  return SHARE_VERSION + '.' + toB64url(lzwCompress(utf8(payload)));
}
function decodeShare(str) {
  const m = /^(\d+)\.([A-Za-z0-9_-]+)$/.exec(String(str || '').trim());
  if (!m) throw new Error('This link is incomplete');
  if (m[1] !== SHARE_VERSION) throw new Error('This link was made by a newer version of PinSketch');
  let obj;
  try { obj = JSON.parse(fromUtf8(lzwDecompress(fromB64url(m[2])))); } catch (e) { throw new Error('This link is damaged or was cut off'); }
  if (!obj || typeof obj !== 'object') throw new Error('This link is damaged');
  const level = obj.l === 'advanced' ? 'advanced' : 'beginner';
  const lesson = typeof obj.d === 'string' && /^[\w-]{1,40}$/.test(obj.d) ? obj.d : null;
  return { level, lesson, circuit: sanitizeCircuit(obj.c) };
}
// true when the circuit has a microcontroller with code (that code runs as JavaScript in the page)
function hasCode(json) { return json.comps.some(c => PARTS[c.type] && PARTS[c.type].mcu); }

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { lzwCompress, lzwDecompress, toB64url, fromB64url, compactCircuit, sanitizeCircuit, encodeShare, decodeShare, hasCode });
