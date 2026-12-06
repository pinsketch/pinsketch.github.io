/* PinSketch — Arduino / ESP8266 boards: the page's side.
 * The code itself runs in a locked-down Web Worker (js/mcu-run.js). This file starts it, answers
 * its questions (pin levels, time) and carries out its commands (pins, Serial, LCD, Wi-Fi, web
 * server) on the simulated circuit. Every message from the worker is checked here: unknown
 * commands stop the board, numbers are clamped and text is cut to a safe length.
 * Tests (app.inProcess) run the same runner in the page with a simulated clock.
 */
'use strict';

const STOP = MCU_RT.STOP;
let MCU_WORKER_URL = null;
function mcuWorkerUrl() { // built from source text: also works for pages opened as files
  if (!MCU_WORKER_URL) MCU_WORKER_URL = URL.createObjectURL(new Blob(['"use strict";\n(' + MCU_RUNTIME.toString() + ')().workerMain(self);\n'], { type: 'text/javascript' }));
  return MCU_WORKER_URL;
}

const MCU_LIMITS = { text: 4000, batch: 20000 };
const mcuNum = x => { x = Number(x); return Number.isFinite(x) ? x : 0; };
const mcuTxt = (x, n) => String(x == null ? '' : x).slice(0, n || MCU_LIMITS.text);

class MCU {
  constructor(app, comp) {
    this.app = app; this.c = comp; this.alive = false; this.pending = new Set();
    this.isESP = comp.type === 'esp8266';
    this.server = null; this.warned = new Set(); this.httpWait = new Map(); this.rid = 0;
    // timers and time: real ones in the browser; the tests pass a simulated clock (app.clock)
    this.T = app.clock || { now: () => performance.now(), set: (f, ms) => setTimeout(f, ms), clear: h => clearTimeout(h) };
  }
  log(s) { this.app.serialWrite(this.c, s); this.c.st.tx = true; this.T.clear(this._txT); this._txT = this.T.set(() => { this.c.st.tx = false; this.app.markDirty(); }, 80); this.app.markDirty(); }
  warn(s) { if (this.warned.has(s) || this.warned.size > 50) return; this.warned.add(s); this.app.serialWrite(this.c, '⚠ ' + s + '\n', 'warn'); }
  sleep(ms) {
    return new Promise((res, rej) => {
      if (!this.alive) return rej(STOP);
      const h = { rej };
      h.t = this.T.set(() => { this.pending.delete(h); this.alive ? res() : rej(STOP); }, Math.max(0, Math.min(1e7, ms)));
      this.pending.add(h);
    });
  }
  stop() {
    this.alive = false;
    if (this.worker) { this.worker.terminate(); this.worker = null; }
    for (const h of this.pending) { this.T.clear(h.t); h.rej(STOP); }
    this.pending.clear();
    for (const r of this.httpWait.values()) if (!r.done) { r.done = true; r.resolve({ code: 0, body: 'The board stopped.' }); }
    this.httpWait.clear();
    this.T.clear(this._wifiT);
    this.c.st.io = {}; this.c.st.running = false; this.c.st.wifi = false;
    if (this.server) this.app.browserServer(this, null);
    this.server = null;
    this.app.markDirty();
  }
  gpio(p) {
    if (typeof p === 'string') { const m = /^([AD])(\d+)$/.exec(p); if (m) p = this.isESP ? ESP_GPIO[p] : (m[1] === 'A' ? 14 + +m[2] : +m[2]); }
    p = Number(p);
    return Number.isInteger(p) && p >= 0 && p < 64 ? p : -1;
  }
  readNet(gpio) {
    const n = mcuPinName(this.c, gpio); if (!n) return { v: null, lvl: 0 };
    this.app.ensureSolved();
    const S = this.app.solver, net = S.net(this.c, n);
    return net ? { v: net.v, lvl: net.lvl } : { v: null, lvl: 0 };
  }
  io() { return this.c.st.io || (this.c.st.io = {}); }

  /* ---- what the code may ask for: op name → handler(args). Nothing else is accepted. ---- */
  ops() {
    if (this._ops) return this._ops;
    const self = this, c = this.c, app = this.app, io = () => this.io();
    const pin = p => self.gpio(typeof p === 'string' ? p.slice(0, 4) : p);
    const write = (p, v) => {
      if (p < 0) return;
      let e = io()[p];
      if (!e) e = io()[p] = { mode: 'INPUT', val: 0 };
      const old = e.val;
      if (e.mode === 'OUTPUT') { e.val = v ? 1 : 0; e.lvl = null; }
      else { e.mode = v ? 'INPUT_PULLUP' : 'INPUT'; self.warn(`digitalWrite(${p}) used before pinMode(${p}, OUTPUT) — the pin is still an INPUT, so the LED will not light. Add pinMode in setup().`); }
      app.markDirty();
      if (old !== e.val && app.hasEdgeParts && app.hasEdgeParts()) app.ensureSolved(); // let clocked chips see every pulse
    };
    const lcd = () => {
      const d = app.findI2CLcd(c);
      if (!d) self.warn('No I2C LCD found. Wire LCD SDA → ' + (self.isESP ? 'D2' : 'A4') + ' and SCL → ' + (self.isESP ? 'D1' : 'A5') + ' (plus VCC and GND).');
      return d;
    };
    const blank = () => ['                ', '                '];
    const O = Object.create(null);
    Object.assign(O, {
      pinMode([p, m]) { p = pin(p); if (p < 0) return; io()[p] = { mode: ['OUTPUT', 'INPUT', 'INPUT_PULLUP'].includes(m) ? m : 'INPUT', val: 0, lvl: null }; app.markDirty(); },
      digitalWrite([p, v]) { write(pin(p), v ? 1 : 0); },
      digitalRead([p]) {
        p = pin(p); if (p < 0) return 0;
        const e = io()[p];
        if (e && e.mode === 'OUTPUT') return e.val;
        return self.readNet(p).v === 1 ? 1 : 0;
      },
      analogRead([p]) {
        p = pin(p); if (p < 0) return 0;
        if (!self.isESP && p < 6) p += 14;
        if (self.isESP && p === 0) p = 17;
        const r = self.readNet(p);
        if (r.v === 'X') return 0;
        const n = mcuPinName(c, p); app.ensureSolved();
        const V = n ? app.solver.volts(c, n) : 0, vref = self.isESP ? 3.3 : 5;
        if (r.v === null && !V) return Math.floor(Math.random() * 40);
        return Math.max(0, Math.min(1023, Math.round(V / vref * 1023)));
      },
      analogWrite([p, v]) {
        p = pin(p); if (p < 0) return;
        v = Math.max(0, Math.min(255, Math.round(mcuNum(v))));
        if (!self.isESP && !UNO_PWM.includes(p)) { self.warn(`Pin ${p} has no PWM (~). On the UNO use 3, 5, 6, 9, 10 or 11.`); io()[p] = { mode: 'OUTPUT', val: v >= 128 ? 1 : 0, lvl: null }; }
        else io()[p] = { mode: 'OUTPUT', val: v > 0 ? 1 : 0, lvl: v / 255 };
        app.markDirty();
      },
      shiftOut([dp, cp, order, val]) {
        dp = pin(dp); cp = pin(cp); val = mcuNum(val);
        for (let i = 0; i < 8; i++) {
          const bitv = order ? (val >> (7 - i)) & 1 : (val >> i) & 1;
          write(dp, bitv); app.ensureSolved();
          write(cp, 1); app.ensureSolved();
          write(cp, 0); app.ensureSolved();
        }
      },
      tone([p, f, d]) {
        p = pin(p); if (p < 0) return;
        O.pinMode([p, 'OUTPUT']); write(p, 1);
        if (typeof Sound !== 'undefined') { Sound.mcuHz = Math.max(31, Math.min(8000, mcuNum(f) || 1000)); Sound.mcuOwner = self; }
        d = mcuNum(d);
        if (d > 0) self.T.set(() => { if (self.alive) { write(p, 0); if (typeof Sound !== 'undefined') Sound.mcuHz = null; } }, Math.min(d, 1e7));
      },
      noTone([p]) { write(pin(p), 0); if (typeof Sound !== 'undefined') Sound.mcuHz = null; },
      millis: () => Math.floor(self.T.now() - self.t0),
      micros: () => Math.floor((self.T.now() - self.t0) * 1000),
      sleep: ([ms]) => self.sleep(Math.max(0, mcuNum(ms))),
      yield() { if (!self.alive) throw STOP; return 0; },
      async loop() { // between two loop() runs, as on the real board
        const n = self.T.now();
        if (n - self._last > 8) { self._last = n; await self.sleep(0); }
        await self.sleep(1);
      },
      end: () => 0,
      log([s]) { self.log(mcuTxt(s, MCU_LIMITS.text * 4)); },
      warn([s]) { self.warn(mcuTxt(s, 200)); },
      note([s]) { app.serialWrite(c, mcuTxt(s, 200), 'warn'); },
      started() { app.serialWrite(c, `— ${PARTS[c.type].name}: upload OK, running —\n`, 'sys'); },
      compileError([m]) { app.serialWrite(c, 'Compile error: ' + mcuTxt(m, 500) + '\n', 'err'); self.stop(); },
      runtimeError([m]) { app.serialWrite(c, 'Runtime error: ' + mcuTxt(m, 500) + '\n', 'err'); self.stop(); },
      lcd([kind, a, b, s]) {
        const d = lcd(); if (!d) return;
        if (kind === 'init') { d.st.ready = true; d.st.buf = blank(); }
        else if (kind === 'bl') d.st.bl = !!a;
        else if (kind === 'clear') d.st.buf = blank();
        else if (kind === 'left') d.st.buf = d.st.buf.map(l => l.slice(1) + ' ');
        else if (kind === 'right') d.st.buf = d.st.buf.map(l => ' ' + l.slice(0, 15));
        else if (kind === 'print') {
          const cy = Math.trunc(mcuNum(b)); let cx = Math.trunc(mcuNum(a));
          for (const ch of [...mcuTxt(s, 80)]) {
            if (cy >= 0 && cy < 2 && cx >= 0 && cx < 16) { const l = d.st.buf[cy]; d.st.buf[cy] = l.slice(0, cx) + ch + l.slice(cx + 1); }
            cx++;
          }
        }
        app.markDirty();
      },
      wifiBegin() {
        self.T.clear(self._wifiT);
        self._wifiT = self.T.set(() => {
          if (!self.alive) return;
          c.st.wifi = true; app.markDirty(); app.browserServer(self, self.server);
          self.toRunner('wifi', { on: true });
        }, 1200);
      },
      softAP() { c.st.wifi = true; app.markDirty(); },
      wifiOff() { self.T.clear(self._wifiT); c.st.wifi = false; app.markDirty(); },
      serverBegin() { self.server = { started: true }; app.browserServer(self, self.server); },
      serverClose() { if (self.server) self.server.started = false; },
      httpReply([rid, code, type, body]) {
        const r = self.httpWait.get(rid);
        if (!r || r.done) return;
        r.done = true; self.httpWait.delete(rid);
        r.resolve({ code: Math.trunc(mcuNum(code)), type: mcuTxt(type, 100), body: mcuTxt(body, 200000) });
      },
    });
    return (this._ops = O);
  }
  // one command from the code; anything unexpected stops the board
  exec(op, a) {
    if (!this.alive) throw STOP;
    const f = typeof op === 'string' && Object.prototype.hasOwnProperty.call(this.ops(), op) ? this.ops()[op] : null;
    if (!f || !Array.isArray(a) || a.length > 6 || !a.every(x => x === null || ['number', 'string', 'boolean', 'undefined'].includes(typeof x))) {
      this.app.serialWrite(this.c, 'Stopped: the code sent something the simulator does not accept.\n', 'err');
      this.stop();
      throw STOP;
    }
    return f.call(this.ops(), a);
  }

  /* ---- sandbox (browser) or in-process (tests) ---- */
  toRunner(t, data) {
    if (!this.alive) return;
    if (this.worker) this.worker.postMessage(Object.assign({ t }, data));
    else if (this.runner) {
      if (t === 'serial') this.runner.serial(data.s);
      else if (t === 'http') this.runner.http(data.rid, data.path, data.args);
      else if (t === 'wifi') this.runner.wifi(data.on);
    }
  }
  onWorker(m) {
    if (!this.alive || !m || typeof m !== 'object' || m.t !== 'b') return;
    const calls = Array.isArray(m.c) ? m.c : null;
    if (!calls || calls.length > MCU_LIMITS.batch) { this.app.serialWrite(this.c, 'Stopped: the code sent too much at once.\n', 'err'); this.stop(); return; }
    try {
      let logs = '';
      const flushLogs = () => { if (logs) { this.exec('log', [logs.slice(-MCU_LIMITS.text * 4)]); logs = ''; } };
      for (const k of calls) {
        if (!Array.isArray(k)) { this.exec(null, []); return; }
        if (k[0] === 'log' && Array.isArray(k[1]) && k[1].length === 1) { logs += mcuTxt(k[1][0]); continue; } // print bursts → one line of output
        flushLogs();
        this.exec(k[0], k[1]);
        if (!this.alive) return;
      }
      flushLogs();
      if (m.id === undefined) return;
      if (!Number.isInteger(m.id)) return this.exec(null, []);
      const w = this.worker;
      Promise.resolve(this.exec(m.op, m.a)).then(v => {
        if (this.alive && this.worker === w) w.postMessage({ t: 'r', id: m.id, v: typeof v === 'number' ? v : 0 });
      }, () => { /* stopped */ });
    } catch (e) {
      if (e !== STOP) { this.app.serialWrite(this.c, 'Simulator error: ' + e.message + '\n', 'err'); this.stop(); }
    }
  }

  sendSerial(text) { this.toRunner('serial', { s: mcuTxt(text, 2000) }); }
  request(pathQ) { // called by the virtual browser
    return new Promise((resolve) => {
      if (!this.alive || !this.server || !this.server.started) return resolve({ code: 0, body: 'Server not started' });
      const [p, q] = String(pathQ).split('?');
      const args = {};
      if (q) for (const [k, v] of new URLSearchParams(q)) args[k] = v;
      const rid = ++this.rid, r = { resolve, done: false };
      this.httpWait.set(rid, r);
      this.toRunner('http', { rid, path: p || '/', args });
      this.T.set(() => { if (!r.done) { r.done = true; this.httpWait.delete(rid); resolve({ code: 0, body: 'Timed out — is server.handleClient() called inside loop()?' }); } }, 4000);
    });
  }

  async start() {
    this.stop();
    this.alive = true; this.warned = new Set(); this._ops = null;
    this.t0 = this._last = this.T.now();
    this.c.st.io = {}; this.c.st.running = true; this.c.st.wifi = false;
    this.app.markDirty();
    const board = { isESP: this.isESP, id: String(this.c.id), consts: this.isESP ? Object.assign({}, ESP_GPIO) : null };
    const code = String(this.c.props.code || '');
    if (this.app.inProcess) { // tests: same runner, in the page, simulated clock
      const host = { call: (op, a) => { this.exec(op, a); }, req: (op, a) => this.exec(op, a) };
      this.runner = MCU_RT.createRunner(host, board, AsyncFn);
      try { await this.runner.start(code); } catch (e) { if (e !== STOP) throw e; }
      return;
    }
    if (typeof Worker === 'undefined') { this.app.serialWrite(this.c, 'This browser cannot run Arduino code safely (Web Workers are not available).\n', 'err'); this.stop(); return; }
    let w;
    try { w = new Worker(mcuWorkerUrl()); } catch (e) { this.app.serialWrite(this.c, 'This browser blocked the safe code runner (' + e.message + ').\n', 'err'); this.stop(); return; }
    this.worker = w;
    w.onmessage = e => { if (this.worker === w) this.onWorker(e.data); };
    w.onerror = e => { if (this.worker === w) { e.preventDefault(); this.app.serialWrite(this.c, 'Runtime error: ' + (e.message || 'the code crashed') + '\n', 'err'); this.stop(); } };
    w.postMessage({ t: 'start', code, board });
  }
}

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { MCU, mcuWorkerUrl });
