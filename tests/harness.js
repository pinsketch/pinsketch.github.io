/* PinSketch — test harness
 * Runs the real circuit engine without the editor: build a lesson, flip inputs,
 * advance simulated time, read lamps and probes. Works in the browser
 * (tests/index.html) and in Node (tests/run-node.js).
 */
'use strict';

/* simulated time for Arduino code: setTimeout/now without waiting for real time */
class SimClock {
  constructor(t) { this.t = t; this.q = []; this.seq = 0; }
  now() { return this.t; }
  set(f, ms) { const h = { at: this.t + Math.max(0, +ms || 0), f, id: this.seq++ }; this.q.push(h); return h; }
  clear(h) { const i = this.q.indexOf(h); if (i >= 0) this.q.splice(i, 1); }
  next(t) { // the earliest timer due at or before t
    let best = null;
    for (const h of this.q) if (h.at <= t && (!best || h.at < best.at || (h.at === best.at && h.id < best.id))) best = h;
    if (best) this.q.splice(this.q.indexOf(best), 1);
    return best;
  }
}
const settle = async () => { for (let i = 0; i < 40; i++) await null; }; // let awaiting code run

class Sim {
  constructor(circ) { this.circ = circ; this.S = new Solver(circ); this.now = 1000; this.clock = new SimClock(1000); this.mcus = []; this.serial = ''; this.onRun = null; this.S.run(); }
  static demo(id) {
    const d = DEMOS.find(x => x.id === id);
    if (!d) throw new Error('No lesson with id ' + id);
    return new Sim(buildDemo(d));
  }
  // find a part by type and (optionally) its label; throws if missing or ambiguous
  find(type, label) {
    const list = this.all(type).filter(c => label === undefined || c.props.label === label);
    if (list.length !== 1) throw new Error(`Expected one ${type}${label !== undefined ? ' "' + label + '"' : ''}, found ${list.length}`);
    return list[0];
  }
  all(type) { return this.circ.comps.filter(c => c.type === type); }
  run() { this.S.run(); this.dirty = false; if (this.onRun) this.onRun(this); return this; }
  set(c, on) { c.props.on = !!on; return this.run(); }                 // switch, logic input
  press(c, down) { c.st.pressed = !!down; return this.run(); }         // push button
  dip(c, i, on) { c.props.sw[i] = !!on; return this.run(); }           // DIP switch
  // brightness 0..1 for bulbs, LEDs, buzzers, motors; HIGH/LOW for logic probes
  level(c) { return c.type === 'probe' ? (this.S.v(c, 'A') === 1 ? 1 : 0) : this.S.load(c); }
  lit(c) { return this.level(c) > 0; }
  // advance simulated time the same way App.frame() does
  advance(ms, step) {
    step = step || 4;
    const S = this.S;
    for (let t = 0; t < ms; t += step) {
      this.now += step;
      let dirty = false;
      for (const c of this.circ.comps) { const d = PARTS[c.type]; if (d.tick && d.tick(c, this.now, S)) dirty = true; }
      if (dirty) this.run();
      if (S.hasCaps() || S.av) { S.analogStep(step / 1000); this.run(); }
    }
    return this;
  }
  /* ---- Arduino / ESP8266 boards (same runtime as the editor, simulated clock) ---- */
  appShim() {
    const sim = this, S = this.S;
    return {
      clock: this.clock, solver: S, circ: this.circ, inProcess: true, // the browser runs code in a sandboxed worker; tests run the same runner here
      serialWrite: (c, t) => { sim.serial += t || ''; },
      markDirty: () => { sim.dirty = true; },
      ensureSolved: () => { if (sim.dirty) sim.run(); },
      hasEdgeParts: () => sim.circ.comps.some(c => PARTS[c.type].edge),
      findI2CLcd(board) { // same wiring rule as App.findI2CLcd
        if (sim.dirty) sim.run();
        const sda = S.root(board, board.type === 'uno' ? 'A4' : 'D2'), scl = S.root(board, board.type === 'uno' ? 'A5' : 'D1');
        return sim.circ.comps.find(c => c.type === 'lcd_i2c' && S.root(c, 'SDA') === sda && S.root(c, 'SCL') === scl) || null;
      },
      browserServer() { },
    };
  }
  // press ▶ Run on every board
  async boot() {
    for (const m of this.mcus) m.stop();
    this.mcus = [];
    const app = this.appShim();
    for (const c of this.circ.comps) if (PARTS[c.type].mcu) { const m = new MCU(app, c); this.mcus.push(m); m.start(); }
    await settle(); if (this.dirty) this.run();
    return this;
  }
  // let simulated time pass with the boards running (1 ms steps)
  async wait(ms) {
    const S = this.S, end = this.now + ms;
    while (this.now < end) {
      this.now += 1; this.clock.t = this.now;
      let h;
      while ((h = this.clock.next(this.now))) { h.f(); await settle(); }
      for (const c of this.circ.comps) { const d = PARTS[c.type]; if (d.tick && d.tick(c, this.now, S)) this.dirty = true; }
      if (S.hasCaps() || S.av) { S.analogStep(0.001); this.dirty = true; }
      if (this.dirty) this.run();
    }
    return this;
  }
  type(text) { for (const m of this.mcus) if (m.alive) m.sendSerial(text + '\n'); return this; } // Serial Monitor → Send
  async http(path) { // a page request from the Wi-Fi tab
    const m = this.mcus.find(x => x.server && x.server.started);
    if (!m) throw new Error('no web server running');
    let res = null; m.request(path).then(r => { res = r; });
    for (let t = 0; t < 5000 && !res; t += 10) await this.wait(10);
    return res;
  }
  stopBoards() { for (const m of this.mcus) m.stop(); this.mcus = []; }

  // problems the editor would show in its warning banner
  problems() {
    const S = this.S, out = [];
    if (S.shorts) out.push('short circuit');
    if (S.oscillating) out.push('oscillating');
    for (const c of this.circ.comps) {
      if (PARTS[c.type].pinNames && c.vis && c.vis.pw === false) out.push('unpowered ' + c.type);
      if (c.vis && c.vis.burnt) out.push('burnt ' + c.type);
    }
    return out;
  }
}

/* ---------- tiny test runner ---------- */
const TESTS = [];
function test(name, fn) { TESTS.push({ name, fn }); }
function assert(ok, msg) { if (!ok) throw new Error(msg || 'assertion failed'); }
function assertEq(got, want, msg) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) throw new Error((msg ? msg + ': ' : '') + 'expected ' + w + ', got ' + g);
}
async function runTests(report) {
  const results = [];
  for (const t of TESTS) {
    const t0 = Date.now();
    let err = null;
    try { await t.fn(); } catch (e) { err = e; }
    const r = { name: t.name, ok: !err, error: err ? (err.message || String(err)) : '', ms: Date.now() - t0 };
    results.push(r);
    if (report) report(r);
  }
  return results;
}

if (typeof module !== 'undefined') module.exports = { Sim, SimClock, test, assert, assertEq, runTests, TESTS };
