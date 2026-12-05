/* PinSketch — lesson goals ("did I get it right?")
 * Each lesson can list goals that are checked automatically against the live circuit.
 * Goals tick in order: a goal only counts once the ones before it are done, so
 * "turn it on, then off again" style steps work. A ticked goal stays ticked.
 *
 *   check(g, mem) -> true when done. g reads the circuit (see GoalCtx); mem is a per-goal
 *                    object kept while the lesson is open (e.g. combinations tried so far).
 *   solve(sim)    -> used only by the tests: drives the lesson (tests/harness.js Sim) so the
 *                    goal becomes true. Proves every goal can actually be reached.
 */
'use strict';

class GoalCtx {
  constructor(circ, S) { this.circ = circ; this.S = S; }
  parts(type, label) { return this.circ.comps.filter(c => c.type === type && (label === undefined || c.props.label === label)); }
  one(type, label) { return this.parts(type, label)[0] || null; }
  byX(type) { return this.parts(type).sort((a, b) => a.x - b.x || a.y - b.y); }
  isLit(c) {
    if (!c) return false;
    if (c.type === 'probe') return this.S.v(c, 'A') === 1;
    return this.S.load(c) > 0 && !(c.vis && c.vis.burnt);
  }
  lit(type, label) { return this.parts(type, label).some(c => this.isLit(c)); }
  level(c) { return c ? this.S.load(c) : 0; }
  on(type, label) { const c = this.one(type, label); return !!(c && PARTS[c.type].input && PARTS[c.type].input.get(c)); }
  // the current on/off pattern of the labelled inputs, e.g. "10"
  combo(type, labels) { return labels.map(l => this.on(type, l) ? 1 : 0).join(''); }
  // remember a pattern; true once `n` different patterns have been seen
  seenAll(mem, key, n) { mem.seen = mem.seen || {}; mem.seen[key] = 1; return Object.keys(mem.seen).length >= n; }
}

// shared goal shapes
const G_ALL_COMBOS = (labels, n) => ({
  text: `Try all ${n} combinations of ${labels.join(' and ')} and watch the output`,
  check: (g, m) => g.seenAll(m, g.combo('logicin', labels), n),
  solve: s => { for (let i = 0; i < n; i++) labels.forEach((l, k) => s.set(s.find('logicin', l), (i >> k) & 1)); },
});
const setIns = (s, map) => { for (const l in map) s.set(s.find('logicin', l), map[l]); };

const LESSON_GOALS = {
  /* ---------------- beginner ---------------- */
  'b-simple': [
    { text: 'Click the switch to turn it ON. The loop is closed, so the bulb lights.', check: g => g.lit('bulb'), solve: s => s.set(s.find('switch'), true) },
    { text: 'Turn the switch OFF again. The loop is broken, so the bulb goes out.', check: g => !g.lit('bulb'), solve: s => s.set(s.find('switch'), false) },
  ],
  'b-series': [
    { text: 'Turn both switches ON. All four bulbs light, but the series ones are dimmer.', check: g => g.parts('bulb').length === 4 && g.parts('bulb').every(c => g.isLit(c)), solve: s => s.all('switch').forEach(c => s.set(c, true)) },
    { text: 'Turn on ✏️ Edit, then delete one SERIES bulb (left). The other series bulb goes out.', check: g => { const s = g.parts('bulb').filter(c => c.x < 25); return s.length === 1 && !g.isLit(s[0]) && g.parts('switch').every(c => c.props.on); }, solve: s => { s.circ.remove(s.all('bulb').find(c => c.x < 25)); s.run(); } },
    { text: 'Now delete one PARALLEL bulb (right). The other one stays on.', check: g => { const p = g.parts('bulb').filter(c => c.x > 25); return p.length === 1 && g.isLit(p[0]); }, solve: s => { s.circ.remove(s.all('bulb').find(c => c.x > 25)); s.run(); } },
  ],
  'b-bell': [
    { text: 'Press and hold the red button. The buzzer beeps.', check: g => g.lit('buzzer'), solve: s => s.press(s.find('button'), true) },
    { text: 'Flip the Fan switch. The motor spins.', check: g => g.lit('motor'), solve: s => s.set(s.find('switch', 'Fan'), true) },
  ],
  'b-swlogic': [
    { text: 'Light the "A AND B" bulb. (Which switches must be ON?)', check: g => g.lit('bulb', 'A AND B'), solve: s => { s.set(s.find('switch', 'A'), true); s.set(s.find('switch', 'B'), true); } },
    { text: 'Light the "C OR D" bulb with only ONE of its switches ON.', check: g => g.lit('bulb', 'C OR D') && g.on('switch', 'C') !== g.on('switch', 'D'), solve: s => s.set(s.find('switch', 'C'), true) },
  ],
  'b-and': [
    { text: 'Make the lamp light: Y = 1.', check: g => g.lit('probe'), solve: s => setIns(s, { A: 1, B: 1 }) },
    G_ALL_COMBOS(['A', 'B'], 4),
  ],
  'b-or': [
    { text: 'Make the lamp light with only ONE input set to 1.', check: g => g.lit('probe') && g.on('logicin', 'A') !== g.on('logicin', 'B'), solve: s => setIns(s, { A: 1 }) },
    G_ALL_COMBOS(['A', 'B'], 4),
  ],
  'b-not': [
    { text: 'Make the lamp go OFF. (What must A be?)', check: g => !g.lit('probe'), solve: s => setIns(s, { A: 1 }) },
    G_ALL_COMBOS(['A'], 2),
  ],
  'b-xor': [
    { text: 'Make the lamp light: the inputs must be different.', check: g => g.lit('probe'), solve: s => setIns(s, { A: 1 }) },
    { text: 'Now set both inputs to 1. Is the lamp on or off?', check: g => g.on('logicin', 'A') && g.on('logicin', 'B') && !g.lit('probe'), solve: s => setIns(s, { A: 1, B: 1 }) },
  ],
  'b-nand': [
    { text: 'Make the NAND lamp go OFF.', check: g => !g.lit('probe', 'NAND'), solve: s => setIns(s, { A: 1, B: 1 }) },
    { text: 'Now make the NOR lamp light.', check: g => g.lit('probe', 'NOR'), solve: s => setIns(s, { A: 0, B: 0 }) },
  ],
  'b-universal': [
    { text: 'Light the "A AND B" lamp, built from 2 NANDs.', check: g => g.lit('probe', 'A AND B'), solve: s => setIns(s, { A: 1, B: 1 }) },
    { text: 'Make ONLY the "A OR B" lamp light.', check: g => g.lit('probe', 'A OR B') && !g.lit('probe', 'A AND B') && !g.lit('probe', 'NOT A'), solve: s => setIns(s, { A: 1, B: 0 }) },
  ],
  'b-all': [
    { text: 'Find the inputs that make the AND lamp light.', check: g => g.lit('probe', 'AND'), solve: s => setIns(s, { A: 1, B: 1 }) },
    G_ALL_COMBOS(['A', 'B'], 4),
  ],
  'b-half': [
    { text: 'Make Sum = 1 (0 + 1 = 1).', check: g => g.lit('probe', 'Sum') && !g.lit('probe', 'Carry'), solve: s => setIns(s, { A: 1 }) },
    { text: 'Make Carry = 1 (1 + 1 = 10 in binary).', check: g => g.lit('probe', 'Carry'), solve: s => setIns(s, { A: 1, B: 1 }) },
  ],
  'b-full': [
    { text: 'Add 1 + 1 + 1: both Sum and Cout light (11 in binary = 3).', check: g => g.lit('probe', 'Sum') && g.lit('probe', 'Cout'), solve: s => setIns(s, { A: 1, B: 1, Cin: 1 }) },
    G_ALL_COMBOS(['A', 'B', 'Cin'], 8),
  ],
  'b-lcd': [
    { text: 'Show the number 5 on the display (5 = 4 + 1).', check: g => { const h = g.one('hex7'); return !!(h && h.vis && h.vis.n === 5); }, solve: s => setIns(s, { D0: 1, D2: 1 }) },
    { text: 'Show F, the biggest 4-bit number (15).', check: g => { const h = g.one('hex7'); return !!(h && h.vis && h.vis.n === 15); }, solve: s => setIns(s, { D0: 1, D1: 1, D2: 1, D3: 1 }) },
    { text: 'Select the LCD and change its text in the ⚙ Properties tab.', check: g => { const l = g.one('lcd'); return !!(l && l.props.text !== 'Hello, World!'); }, solve: s => { s.find('lcd').props.text = 'Hi'; s.run(); } },
  ],
  'b-volts': [
    { text: 'Close the 3.3 V switch. The bulb glows, but dimly.', check: g => { const b = g.byX('bulb')[0]; return g.isLit(b) && g.level(b) < 0.9; }, solve: s => s.set(s.all('switch').sort((a, b) => a.x - b.x)[0], true) },
    { text: 'Close the 12 V switch. Too much voltage: the bulb burns out!', check: g => { const b = g.byX('bulb')[2]; return !!(b && b.vis && b.vis.burnt); }, solve: s => s.set(s.all('switch').sort((a, b) => a.x - b.x)[2], true) },
    { text: 'Fix it: select the 12 V battery and set it to 5 V in ⚙ Properties.', check: g => { const b = g.byX('bulb')[2]; return g.isLit(b) && !g.parts('bulb').some(c => c.vis && c.vis.burnt); }, solve: s => { s.all('battery').sort((a, b) => a.x - b.x)[2].props.v = 5; s.run(); } },
  ],
  'b-cap': [
    { text: 'Hold the Charge button until the capacitor is full (about 5 V).', check: g => { const c = g.one('capacitor'); return !!(c && (c.st.vc || 0) > 4.5); }, solve: s => { s.press(s.find('button'), true); s.advance(1500); } },
    { text: 'Let go. The LED keeps glowing on the capacitor\'s stored energy.', check: g => g.lit('led') && !g.parts('button').some(b => b.st.pressed), solve: s => { s.press(s.find('button'), false); s.advance(100); } },
  ],
  'b-rc': [
    { text: 'Turn on Start and wait. The Output lamp lights after about 3 seconds.', check: g => g.lit('probe', 'Output'), solve: s => { s.set(s.find('switch', 'Start'), true); s.advance(5000); } },
    { text: 'Hold Discharge to empty the capacitor. The lamp goes off.', check: g => { const c = g.one('capacitor'); return !!(c && (c.st.vc || 0) < 0.5) && !g.lit('probe', 'Output'); }, solve: s => { s.press(s.find('button', 'Discharge'), true); s.advance(200); } },
  ],
  'b-555': [
    { text: 'Watch the LED blink on and off by itself.', check: (g, m) => { (g.lit('led') ? m.on = 1 : m.off = 1); return !!(m.on && m.off); }, solve: s => s.advance(1200) },
    { text: 'Select the capacitor and change it to 47 µF. Now it blinks about 5 times slower.', check: g => { const c = g.one('capacitor'); return !!(c && +c.props.uf === 47); }, solve: s => { s.find('capacitor').props.uf = 47; s.run(); } },
  ],
  'b-latch': [
    { text: 'SET: turn S on, then off again. Q turns on and stays on.', check: g => g.lit('probe', 'Q') && !g.on('logicin', 'S'), solve: s => { setIns(s, { S: 1 }); setIns(s, { S: 0 }); } },
    { text: 'RESET: turn R on, then off again. Q turns off and stays off.', check: g => !g.lit('probe', 'Q') && !g.on('logicin', 'R') && !g.on('logicin', 'S'), solve: s => { setIns(s, { R: 1 }); setIns(s, { R: 0 }); } },
  ],

  /* ---------------- advanced ---------------- */
  'a-bb': [
    { text: 'Press the button. Current flows through the LED and it lights.', check: g => g.lit('led'), solve: s => s.press(s.find('button'), true) },
  ],
  'a-and': [
    { text: 'Turn on DIP switches 1 and 2. The LED lights (1 AND 1 = 1).', check: g => g.lit('led', 'Y'), solve: s => { const d = s.find('dip4'); s.dip(d, 0, true).dip(d, 1, true); } },
    { text: 'Turn on ✏️ Edit and delete the chip\'s red VCC wire. It shows "no power" and the LED goes out.', check: g => { const ic = g.one('ic7408'); return !!(ic && ic.vis && ic.vis.pw === false) && !g.lit('led', 'Y'); }, solve: s => { s.circ.wires.filter(w => w.color === '#dc2626').forEach(w => s.circ.remove(w)); s.run(); } },
  ],
  'a-half': [
    { text: 'Make the Carry LED light (1 + 1 = 10).', check: g => g.lit('led', 'Carry'), solve: s => { const d = s.find('dip4'); s.dip(d, 0, true).dip(d, 1, true); } },
    { text: 'Try all 4 combinations of DIP switches 1 and 2.', check: (g, m) => { const d = g.one('dip4'); return !!d && g.seenAll(m, (d.props.sw[0] ? 1 : 0) + '' + (d.props.sw[1] ? 1 : 0), 4); }, solve: s => { const d = s.find('dip4'); for (let i = 0; i < 4; i++) s.dip(d, 0, i & 1).dip(d, 1, (i >> 1) & 1); } },
  ],
  'u-blink': [
    { text: 'In 💻 Code, change both delay(500) to delay(100), then press ▶ Run. It blinks 5 times faster.', check: g => { const u = g.one('uno'); if (!u || !u.st.running) return false; const ds = [...String(u.props.code).matchAll(/delay\(\s*(\d+)\s*\)/g)].map(m => +m[1]); return ds.length > 0 && ds.every(v => v < 500); }, solve: s => { const u = s.find('uno'); u.props.code = u.props.code.replace(/delay\(500\)/g, 'delay(100)'); u.st.running = true; } },
  ],
};

/* Tracks progress for one open lesson. */
class GoalTracker {
  constructor(lessonId, done) {
    this.id = lessonId;
    this.goals = LESSON_GOALS[lessonId] || [];
    this.done = new Set((done || []).filter(i => i >= 0 && i < this.goals.length));
    this.mem = this.goals.map(() => ({}));
  }
  get complete() { return this.goals.length > 0 && this.done.size === this.goals.length; }
  // check all goals against the circuit; returns the indexes that were just completed
  evaluate(circ, S) {
    const g = new GoalCtx(circ, S), fresh = [];
    let prevDone = true;
    this.goals.forEach((goal, i) => {
      if (this.done.has(i)) return;
      let ok = false;
      try { ok = !!goal.check(g, this.mem[i]); } catch (e) { ok = false; }
      if (ok && prevDone) { this.done.add(i); fresh.push(i); } else prevDone = false;
    });
    return fresh;
  }
  // index of the goal the student should work on next (-1 when finished)
  current() { for (let i = 0; i < this.goals.length; i++) if (!this.done.has(i)) return i; return -1; }
}

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { GoalCtx, GoalTracker, LESSON_GOALS });
