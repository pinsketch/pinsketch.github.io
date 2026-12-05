/* PinSketch — test harness
 * Runs the real circuit engine without the editor: build a lesson, flip inputs,
 * advance simulated time, read lamps and probes. Works in the browser
 * (tests/index.html) and in Node (tests/run-node.js).
 */
'use strict';

class Sim {
  constructor(circ) { this.circ = circ; this.S = new Solver(circ); this.now = 1000; this.S.run(); }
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
  run() { this.S.run(); return this; }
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
      if (dirty) S.run();
      if (S.hasCaps() || S.av) { S.analogStep(step / 1000); S.run(); }
    }
    return this;
  }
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
function runTests(report) {
  const results = [];
  for (const t of TESTS) {
    const t0 = Date.now();
    let err = null;
    try { t.fn(); } catch (e) { err = e; }
    const r = { name: t.name, ok: !err, error: err ? (err.message || String(err)) : '', ms: Date.now() - t0 };
    results.push(r);
    if (report) report(r);
  }
  return results;
}

if (typeof module !== 'undefined') module.exports = { Sim, test, assert, assertEq, runTests, TESTS };
