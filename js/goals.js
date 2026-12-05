/* PinSketch — lesson goals ("did I get it right?")
 * Each lesson can list goals that are checked automatically against the live circuit.
 * Goals tick in order: a goal only counts once the ones before it are done, so
 * "turn it on, then off again" style steps work. A ticked goal stays ticked.
 *
 *   check(g, mem) -> true when done. g reads the circuit (see GoalCtx); mem is a per-goal
 *                    object kept while the lesson is open (e.g. combinations tried so far).
 *   solve(sim)    -> used only by the tests: drives the lesson (tests/harness.js Sim) so the
 *                    goal becomes true. Proves every goal can actually be reached. May be async:
 *                    Arduino lessons boot the board and let simulated time pass.
 */
'use strict';

class GoalCtx {
  constructor(circ, S, now) { this.circ = circ; this.S = S; this.now = now || 0; } // now: ms (real in the editor, simulated in tests)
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
  // number shown by labelled LEDs, e.g. { C: 4, S1: 2, S0: 1 }
  ledValue(weights) { let v = 0; for (const l in weights) if (this.lit('led', l)) v += weights[l]; return v; }
  // digit on a 7-segment display (-1 if blank or not a digit)
  digit(type) {
    const c = this.one(type || 'seg7'), on = (c && c.vis && c.vis.on) || {};
    const segs = 'abcdefg'.split('').filter(k => on[k]).join('');
    return segs ? HEX7.indexOf(segs) : -1;
  }
  // text on the I2C LCD, one string per line
  lcd() { const c = this.one('lcd_i2c'); return c && c.st.buf ? c.st.buf.map(l => l.trimEnd()) : ['', '']; }
  running(type) { return this.parts(type).some(c => c.st.running); }
  pressed() { return this.circ.comps.some(c => c.st.pressed); }
  // cond has been true without a break for at least ms (filters out a few-ms glitch while code reacts)
  held(mem, cond, ms) { if (!cond) { mem.since = null; return false; } if (mem.since == null) mem.since = this.now; return this.now - mem.since >= ms; }

  /* ---- "build it yourself" checks (challenges) ---- */
  // an input to flip: a labelled logic input / switch / button, or { dip: 0, sw: 1 } for a DIP switch
  inputHandle(l) {
    if (l && typeof l === 'object') {
      const d = this.parts('dip4')[l.dip || 0]; if (!d) return null;
      return { get: () => !!d.props.sw[l.sw], set: v => { d.props.sw[l.sw] = !!v; } };
    }
    const c = this.circ.comps.find(k => PARTS[k.type].input && k.props.label === l); if (!c) return null;
    const io = PARTS[c.type].input;
    return { get: () => io.get(c), set: v => io.set(c, v) };
  }
  outputPart(l) { return this.circ.comps.find(c => ['probe', 'led', 'bulb', 'buzzer', 'motor'].includes(c.type) && c.props.label === l) || null; }
  // set some inputs, look at the circuit, then put everything back exactly as the student left it
  withInputs(map, look) {
    const hs = Object.keys(map).map(l => [this.inputHandle(l), map[l]]);
    if (hs.some(([h]) => !h)) return false;
    const saved = hs.map(([h]) => h.get());
    try { hs.forEach(([h, v]) => h.set(v)); this.S.run(); return look(); }
    finally { hs.forEach(([h], k) => h.set(saved[k])); this.S.run(); }
  }
  // true when the outputs follow fn for EVERY combination of the inputs (fn returns 0/1 per output)
  truth(ins, outs, fn) {
    const I = ins.map(l => this.inputHandle(l)), O = outs.map(l => this.outputPart(l));
    if (I.some(h => !h) || O.some(c => !c)) return false;
    const saved = I.map(h => h.get());
    try {
      for (let m = 0; m < (1 << I.length); m++) {
        const bits = I.map((h, k) => (m >> (I.length - 1 - k)) & 1);
        I.forEach((h, k) => h.set(bits[k]));
        this.S.run();
        const want = [].concat(fn(...bits)).map(v => (v ? 1 : 0));
        if (O.some((c, k) => (this.isLit(c) ? 1 : 0) !== want[k])) return false;
      }
      return true;
    } finally { I.forEach((h, k) => h.set(saved[k])); this.S.run(); }
  }
  gates() { return this.circ.comps.filter(c => PARTS[c.type].cat === 'Logic Gates'); }
  onlyGates(types) { const g = this.gates(); return g.length > 0 && g.every(c => types.includes(c.type)); }
  connected(a, pa, b, pb) { const r = this.S.root(a, pa); return r !== null && r === this.S.root(b, pb); }
}

// shared goal shapes
const G_ALL_COMBOS = (labels, n) => ({
  text: `Try all ${n} combinations of ${labels.join(' and ')} and watch the output`,
  check: (g, m) => g.seenAll(m, g.combo('logicin', labels), n),
  solve: s => { for (let i = 0; i < n; i++) labels.forEach((l, k) => s.set(s.find('logicin', l), (i >> k) & 1)); },
});
const setIns = (s, map) => { for (const l in map) s.set(s.find('logicin', l), map[l]); };
// tests only: try every DIP-switch setting until the goal's check passes
const byDips = check => s => {
  const dips = s.all('dip4'), n = dips.length * 4;
  for (let m = 0; m < (1 << n); m++) {
    dips.forEach((d, k) => { for (let i = 0; i < 4; i++) d.props.sw[i] = !!((m >> (k * 4 + i)) & 1); });
    s.run();
    if (check(new GoalCtx(s.circ, s.S), {})) return;
  }
  throw new Error('no DIP setting reaches this goal');
};
const click = (s, c) => { s.press(c, true); s.press(c, false); };
const G_BLINK = (text, type, label) => ({ text, check: (g, m) => { (g.lit(type, label) ? m.on = 1 : m.off = 1); return !!(m.on && m.off); }, solve: s => s.advance(1500) });

const ADD4 = { C4: 16, 'Σ4': 8, 'Σ3': 4, 'Σ2': 2, 'Σ1': 1 };
const LESSON_GOALS = {
  /* ---------------- beginner ---------------- */
  'b-simple': [
    { text: 'Click the switch to turn it ON. The loop is closed, so the bulb lights.', check: g => g.lit('bulb'), solve: s => s.set(s.find('switch'), true) },
    { text: 'Turn the switch OFF again. The loop is broken, so the bulb goes out.', check: g => !g.lit('bulb'), solve: s => s.set(s.find('switch'), false) },
  ],
  'b-series': [
    { text: 'Turn both switches ON. All four bulbs light, but the series ones are dimmer.', check: g => g.parts('bulb').length === 4 && g.parts('bulb').every(c => g.isLit(c)), solve: s => s.all('switch').forEach(c => s.set(c, true)) },
    { text: 'Turn on Edit mode, then delete one SERIES bulb (left). The other series bulb goes out.', check: g => { const s = g.parts('bulb').filter(c => c.x < 25); return s.length === 1 && !g.isLit(s[0]) && g.parts('switch').every(c => c.props.on); }, solve: s => { s.circ.remove(s.all('bulb').find(c => c.x < 25)); s.run(); } },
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
    { text: 'Select the LCD and change its text in the Properties tab.', check: g => { const l = g.one('lcd'); return !!(l && l.props.text !== 'Hello, World!'); }, solve: s => { s.find('lcd').props.text = 'Hi'; s.run(); } },
  ],
  'b-volts': [
    { text: 'Close the 3.3 V switch. The bulb glows, but dimly.', check: g => { const b = g.byX('bulb')[0]; return g.isLit(b) && g.level(b) < 0.9; }, solve: s => s.set(s.all('switch').sort((a, b) => a.x - b.x)[0], true) },
    { text: 'Close the 12 V switch. Too much voltage: the bulb burns out!', check: g => { const b = g.byX('bulb')[2]; return !!(b && b.vis && b.vis.burnt); }, solve: s => s.set(s.all('switch').sort((a, b) => a.x - b.x)[2], true) },
    { text: 'Fix it: select the 12 V battery and set it to 5 V in Properties.', check: g => { const b = g.byX('bulb')[2]; return g.isLit(b) && !g.parts('bulb').some(c => c.vis && c.vis.burnt); }, solve: s => { s.all('battery').sort((a, b) => a.x - b.x)[2].props.v = 5; s.run(); } },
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
    { text: 'Turn on Edit mode and delete the chip\'s red VCC wire. It shows "no power" and the LED goes out.', check: g => { const ic = g.one('ic7408'); return !!(ic && ic.vis && ic.vis.pw === false) && !g.lit('led', 'Y'); }, solve: s => { s.circ.wires.filter(w => w.color === '#dc2626').forEach(w => s.circ.remove(w)); s.run(); } },
  ],
  'a-half': [
    { text: 'Make the Carry LED light (1 + 1 = 10).', check: g => g.lit('led', 'Carry'), solve: s => { const d = s.find('dip4'); s.dip(d, 0, true).dip(d, 1, true); } },
    { text: 'Try all 4 combinations of DIP switches 1 and 2.', check: (g, m) => { const d = g.one('dip4'); return !!d && g.seenAll(m, (d.props.sw[0] ? 1 : 0) + '' + (d.props.sw[1] ? 1 : 0), 4); }, solve: s => { const d = s.find('dip4'); for (let i = 0; i < 4; i++) s.dip(d, 0, i & 1).dip(d, 1, (i >> 1) & 1); } },
  ],
  'a-add2': [
    { text: 'Set the DIP switches so the answer is 2 (binary 10): only S1 lights. Try 1 + 1.', check: g => g.ledValue({ C: 4, S1: 2, S0: 1 }) === 2, solve: byDips(g => g.ledValue({ C: 4, S1: 2, S0: 1 }) === 2) },
    { text: 'Add 3 + 3 = 6 (binary 110): C and S1 light.', check: g => g.ledValue({ C: 4, S1: 2, S0: 1 }) === 6, solve: byDips(g => g.ledValue({ C: 4, S1: 2, S0: 1 }) === 6) },
  ],
  'a-add4': [
    { text: 'Make the answer 8 (binary 01000): only Σ4 lights. Try 5 + 3.', check: g => g.ledValue(ADD4) === 8, solve: byDips(g => g.ledValue(ADD4) === 8) },
    { text: 'Find the biggest sum, 15 + 15 = 30 (11110): every LED lights except Σ1.', check: g => g.ledValue(ADD4) === 30, solve: byDips(g => g.ledValue(ADD4) === 30) },
  ],
  'a-bcd': [
    { text: 'Set the DIP switches to show 5 (binary 0101).', check: g => g.digit() === 5, solve: byDips(g => g.digit() === 5) },
    { text: 'Show 9 (1001), the biggest digit a BCD code can hold.', check: g => g.digit() === 9, solve: byDips(g => g.digit() === 9) },
  ],
  'a-latch': [
    { text: 'Q is on. Press RESET and let go: Q goes off and Q̅ lights, and it stays that way.', check: g => !g.lit('led', 'Q') && g.lit('led', 'Q̅') && !g.pressed(), solve: s => click(s, s.find('button', 'RESET')) },
    { text: 'Press SET and let go. Q lights again: the latch remembers the last button.', check: g => g.lit('led', 'Q') && !g.lit('led', 'Q̅') && !g.pressed(), solve: s => click(s, s.find('button', 'SET')) },
  ],
  'a-555': [
    G_BLINK('Watch the LED blink on and off by itself.', 'led', 'OUT'),
    { text: 'Select the capacitor and change it to 47 µF. The blinking slows down.', check: g => { const c = g.one('capacitor'); return !!(c && +c.props.uf === 47); }, solve: s => { s.find('capacitor').props.uf = 47; s.run(); } },
  ],
  'a-555mono': [
    { text: 'Press START once. The LED turns on.', check: g => g.lit('led', 'ON'), solve: s => { click(s, s.find('button', 'START')); s.advance(200); } },
    { text: 'Wait. After about 5 seconds (1.1 × R × C) it turns off by itself.', check: g => !g.lit('led', 'ON') && !g.pressed(), solve: s => s.advance(6000) },
  ],
  'a-4017': [
    { text: 'Watch the light run along the LEDs until it reaches Q4.', check: g => g.lit('led', 'Q4'), solve: s => s.advance(3000) },
  ],
  'a-counter': [
    { text: 'Watch the counter. Wait until the 8 LED lights: it has counted 8 pulses.', check: g => g.lit('led', '8'), solve: s => s.advance(4000) },
    { text: 'Keep watching until all four LEDs are on: 15 = 8 + 4 + 2 + 1.', check: g => ['8', '4', '2', '1'].every(l => g.lit('led', l)), solve: s => s.advance(4000) },
  ],
  'a-crystal': [
    G_BLINK('Watch the 1 Hz LED: it changes once every half second, a perfect clock tick.', 'led', '1 Hz'),
  ],
  'a-dff': [
    { text: 'Press and release CLOCK. The LED turns on and stays on.', check: g => g.lit('led', 'Q') && !g.pressed(), solve: s => click(s, s.find('button', 'CLOCK')) },
    { text: 'Press CLOCK again. It turns off: each press toggles it.', check: g => !g.lit('led', 'Q') && !g.pressed(), solve: s => click(s, s.find('button', 'CLOCK')) },
  ],
  'a-decoder': [
    { text: 'Set the switches to 101 (5). Only Y5 lights.', check: g => g.lit('led', 'Y5'), solve: byDips(g => g.lit('led', 'Y5')) },
    { text: 'Now light Y7 (111).', check: g => g.lit('led', 'Y7'), solve: byDips(g => g.lit('led', 'Y7')) },
  ],
  'u-button': [
    { text: 'Hold the button. The Arduino reads LOW on pin 2 and lights the LED.', check: g => g.lit('led') && g.pressed(), solve: async s => { await s.boot(); await s.wait(100); s.press(s.find('button'), true); await s.wait(100); } },
  ],
  'u-traffic': [
    { text: 'Watch one full cycle: green, then yellow, then red.', check: (g, m) => { for (const c of g.parts('led')) if (g.isLit(c)) m[c.props.color] = 1; return !!(m.green && m.yellow && m.red); }, solve: async s => { await s.boot(); await s.wait(5000); } },
  ],
  'u-binary': [
    { text: 'Wait until it counts to 15: all four LEDs on (8 + 4 + 2 + 1).', check: g => g.parts('led').length === 4 && g.parts('led').every(c => g.isLit(c)), solve: async s => { await s.boot(); await s.wait(13500); } },
  ],
  'u-serial': [
    { text: 'In the Serial tab, type red and press Send. The red LED lights.', check: g => g.lit('led', 'pin 13') && !g.lit('led', 'pin 12'), solve: async s => { await s.boot(); await s.wait(200); s.type('red'); await s.wait(200); } },
    { text: 'Now type both. Both LEDs light.', check: g => g.lit('led', 'pin 13') && g.lit('led', 'pin 12'), solve: async s => { s.type('both'); await s.wait(200); } },
  ],
  'u-pot': [
    { text: 'Turn the knob all the way up. The LED shines at full brightness.', check: g => { const p = g.one('pot'); return !!(p && p.props.pos >= 95) && g.lit('led'); }, solve: async s => { await s.boot(); s.find('pot').props.pos = 100; s.run(); await s.wait(600); } },
    { text: 'Turn it all the way down. The LED goes dark.', check: g => { const p = g.one('pot'); return !!(p && p.props.pos <= 5) && !g.lit('led'); }, solve: async s => { s.find('pot').props.pos = 0; s.run(); await s.wait(600); } },
  ],
  'u-7seg': [
    { text: 'Watch it count all the way up to 9.', check: g => g.digit() === 9, solve: async s => { await s.boot(); await s.wait(8500); } },
  ],
  'u-dice': [
    { text: 'Press ROLL and let go. The dice stops on a number from 1 to 6.', check: (g, m) => { if (g.pressed()) m.p = 1; const d = g.digit(); return !!m.p && !g.pressed() && d >= 1 && d <= 6; }, solve: async s => { await s.boot(); await s.wait(100); s.press(s.find('button', 'ROLL'), true); await s.wait(300); s.press(s.find('button', 'ROLL'), false); await s.wait(500); } },
  ],
  'u-lcd': [
    { text: 'In the Serial tab, type a message and press Send. It appears on line 2 of the LCD.', check: g => { const l = g.lcd()[1]; return !!l && !/^Uptime/.test(l); }, solve: async s => { await s.boot(); await s.wait(500); s.type('Hi there'); await s.wait(500); } },
  ],
  'u-595': [
    { text: 'Watch the running light travel all the way to Q7.', check: g => g.lit('led', 'Q7'), solve: async s => { await s.boot(); await s.wait(1500); } },
  ],
  'u-cap': [
    { text: 'Change the capacitor to 470 µF and press ▶ Run. τ becomes 4.7 seconds: check the Serial tab.', check: g => { const c = g.one('capacitor'); return !!(c && +c.props.uf === 470) && g.running('uno'); }, solve: async s => { s.find('capacitor').props.uf = 470; await s.boot(); } },
  ],
  'u-counter': [
    { text: 'Press COUNT 3 times. The LCD shows Count: 3.', check: g => /^Count: 3$/.test(g.lcd()[1]), solve: async s => { await s.boot(); await s.wait(300); for (let i = 0; i < 3; i++) { s.press(s.find('button', 'COUNT'), true); await s.wait(80); s.press(s.find('button', 'COUNT'), false); await s.wait(80); } } },
    { text: 'Press RESET. The count goes back to 0.', check: g => /^Count: 0$/.test(g.lcd()[1]), solve: async s => { s.press(s.find('button', 'RESET'), true); await s.wait(80); s.press(s.find('button', 'RESET'), false); await s.wait(80); } },
  ],
  'e-blink': [
    { text: 'Watch the blue LED on the board blink.', check: (g, m) => { const e = g.one('esp8266'), io = e && e.st.running && (e.st.io || {})[2]; if (io && io.mode === 'OUTPUT') m[io.val ? 'on' : 'off'] = 1; return !!(m.on && m.off); }, solve: async s => { await s.boot(); await s.wait(2500); } },
  ],
  'e-web': [
    { text: 'Wait for "Connected!" in the Serial tab. The ESP8266 has joined the Wi-Fi.', check: g => g.parts('esp8266').some(c => c.st.wifi), solve: async s => { await s.boot(); await s.wait(2000); } },
    { text: 'In the Wi-Fi tab, tap the button that turns LED 1 on. It lights.', check: g => g.lit('led'), solve: async s => { await s.http('/led1/on'); await s.wait(50); } },
  ],
  'e-sensor': [
    { text: 'Wait until the ESP8266 is on Wi-Fi, then open the Wi-Fi tab to see the knob\'s reading.', check: g => g.parts('esp8266').some(c => c.st.wifi), solve: async s => { await s.boot(); await s.wait(2000); } },
  ],
  'e-lcd': [
    { text: 'In the Wi-Fi tab, type a message and press Send. It appears on the LCD.', check: g => g.lcd()[0] === 'New message:' && !!g.lcd()[1], solve: async s => { await s.boot(); await s.wait(2000); await s.http('/send?msg=Hello'); await s.wait(50); } },
  ],
  'u-blink': [
    { text: 'In the Code tab, change both delay(500) to delay(100), then press Upload and run. It blinks 5 times faster.', check: g => { const u = g.one('uno'); if (!u || !u.st.running) return false; const ds = [...String(u.props.code).matchAll(/delay\(\s*(\d+)\s*\)/g)].map(m => +m[1]); return ds.length > 0 && ds.every(v => v < 500); }, solve: async s => { const u = s.find('uno'); u.props.code = u.props.code.replace(/delay\(500\)/g, 'delay(100)'); await s.boot(); } },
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
  evaluate(circ, S, now) {
    const g = new GoalCtx(circ, S, now), fresh = [];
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
