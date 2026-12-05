/* PinSketch — tests
 * Every lesson must build and run cleanly; key lessons must behave like the real circuit.
 */
'use strict';

const bits = (n, w) => Array.from({ length: w }, (_, i) => (n >> i) & 1);

/* ============ every part ============ */
for (const type of Object.keys(PARTS)) {
  test(`part ${type}: places, simulates and draws`, () => {
    const circ = new Circuit();
    const c = circ.addComp(type, 10, 10);
    new Solver(circ).run();
    const svg = PARTS[type].draw(c);
    assert(typeof svg === 'string' && svg.length > 0, 'draw() returned nothing');
  });
}

/* ============ every lesson ============ */
for (const d of DEMOS) {
  test(`lesson ${d.id}: builds and runs without warnings`, () => {
    const sim = Sim.demo(d.id);
    assert(sim.circ.comps.length > 0, 'lesson has no parts');
    assertEq(sim.problems(), [], 'warnings');
  });
  test(`lesson ${d.id}: save → open gives the same circuit`, () => {
    const a = buildDemo(d).toJSON();
    const circ = new Circuit(); circ.load(JSON.parse(JSON.stringify(a)));
    assertEq(circ.toJSON(), a);
  });
  test(`lesson ${d.id}: Arduino code compiles`, () => {
    for (const c of buildDemo(d).comps) {
      if (c.props.code === undefined) continue;
      const js = transpileArduino(c.props.code);
      try { new AsyncFn(js); } catch (e) { throw new Error(c.type + ': ' + e.message); }
    }
  });
}

/* ============ beginner behaviour ============ */
test('b-simple: bulb lights only when the switch is closed', () => {
  const sim = Sim.demo('b-simple'), sw = sim.find('switch'), bulb = sim.find('bulb');
  assert(!sim.lit(bulb), 'bulb should be off with the switch open');
  sim.set(sw, true);
  assert(sim.lit(bulb), 'bulb should light with the switch closed');
});

test('b-series: series bulbs are dimmer than parallel bulbs', () => {
  const sim = Sim.demo('b-series');
  for (const s of sim.all('switch')) sim.set(s, true);
  const [s1, s2, p1, p2] = sim.all('bulb').map(b => sim.level(b));
  assert(s1 > 0 && p1 > 0, 'all bulbs should light');
  assert(s1 < p1 && s2 < p2, `series ${s1} should be dimmer than parallel ${p1}`);
});

test('b-bell: buzzer sounds only while the button is held', () => {
  const sim = Sim.demo('b-bell'), btn = sim.find('button'), bz = sim.find('buzzer');
  assert(!sim.lit(bz), 'buzzer should be silent');
  sim.press(btn, true); assert(sim.lit(bz), 'buzzer should sound while pressed');
  sim.press(btn, false); assert(!sim.lit(bz), 'buzzer should stop when released');
});

test('b-half: half adder truth table', () => {
  const sim = Sim.demo('b-half'), A = sim.find('logicin', 'A'), B = sim.find('logicin', 'B');
  const S = sim.find('probe', 'Sum'), C = sim.find('probe', 'Carry');
  for (let n = 0; n < 4; n++) {
    const [a, b] = bits(n, 2);
    sim.set(A, a).set(B, b);
    assertEq([sim.level(S), sim.level(C)], [a ^ b, a & b], `A=${a} B=${b}`);
  }
});

test('b-full: full adder truth table', () => {
  const sim = Sim.demo('b-full');
  const A = sim.find('logicin', 'A'), B = sim.find('logicin', 'B'), Ci = sim.find('logicin', 'Cin');
  const S = sim.find('probe', 'Sum'), Co = sim.find('probe', 'Cout');
  for (let n = 0; n < 8; n++) {
    const [a, b, c] = bits(n, 3), sum = a + b + c;
    sim.set(A, a).set(B, b).set(Ci, c);
    assertEq([sim.level(S), sim.level(Co)], [sum & 1, sum >> 1], `A=${a} B=${b} Cin=${c}`);
  }
});

test('b-latch: SR latch remembers its last set/reset', () => {
  const sim = Sim.demo('b-latch'), S = sim.find('logicin', 'S'), R = sim.find('logicin', 'R'), Q = sim.find('probe', 'Q');
  sim.set(S, 1).set(S, 0); assertEq(sim.level(Q), 1, 'Q after SET');
  sim.set(R, 1).set(R, 0); assertEq(sim.level(Q), 0, 'Q after RESET');
  sim.set(S, 1).set(S, 0); assertEq(sim.level(Q), 1, 'Q after SET again');
});

/* ============ advanced behaviour ============ */
test('a-half: half adder on 74HC86 + 74HC08', () => {
  const sim = Sim.demo('a-half'), dip = sim.find('dip4');
  const S = sim.find('led', 'Sum'), C = sim.find('led', 'Carry');
  for (let n = 0; n < 4; n++) {
    const [a, b] = bits(n, 2);
    sim.dip(dip, 0, a).dip(dip, 1, b);
    assertEq([+sim.lit(S), +sim.lit(C)], [a ^ b, a & b], `A=${a} B=${b}`);
  }
});

test('a-add4: 74HC283 adds every pair of 4-bit numbers', () => {
  const sim = Sim.demo('a-add4'), [dA, dB] = sim.all('dip4');
  const out = ['Σ1', 'Σ2', 'Σ3', 'Σ4', 'C4'].map(l => sim.find('led', l));
  for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
    for (let i = 0; i < 4; i++) { dA.props.sw[3 - i] = !!((a >> i) & 1); dB.props.sw[3 - i] = !!((b >> i) & 1); } // switch 1 = MSB
    sim.run();
    const got = out.reduce((s, led, i) => s | (sim.lit(led) ? 1 << i : 0), 0);
    assertEq(got, a + b, `${a} + ${b}`);
  }
});

/* ============ timing (analog solver) ============ */
// 555 astable: f = 1.44 / ((R1 + 2·R2)·C) = 1.44 / (104 kΩ · 10 µF) ≈ 1.38 Hz
function period555(id) {
  const sim = Sim.demo(id), t = sim.find('ne555'), edges = [];
  let q = t.st.q;
  for (let i = 0; i < 2000; i++) { // 8 s in 4 ms steps
    sim.advance(4);
    if (t.st.q !== q) { q = t.st.q; if (q) edges.push(sim.now); }
  }
  assert(edges.length >= 4, `555 should keep oscillating (saw ${edges.length} rising edges)`);
  const per = edges.slice(-3).map((e, i, a) => i ? e - a[i - 1] : 0).slice(1);
  return per.reduce((s, x) => s + x, 0) / per.length;
}
for (const id of ['b-555', 'a-555']) {
  test(`${id}: 555 blinks at about 1.38 Hz`, () => {
    const ms = period555(id), want = 1000 / 1.385;
    assert(Math.abs(ms - want) / want < 0.15, `period ${Math.round(ms)} ms, expected about ${Math.round(want)} ms`);
  });
}

/* ============ Arduino translator ============ */
function runArduinoExpr(src, expr) {
  const body = transpileArduino(src).replace(/\bawait\s+/g, '') + '\nreturn ' + expr + ';';
  return new Function('__i', body)(x => typeof x === 'number' ? Math.trunc(x) : x); // __i comes from the MCU runtime
}
test('arduino: int division truncates like C', () => {
  assertEq(runArduinoExpr('int a = 7 / 2;', 'a'), 3);
  assertEq(runArduinoExpr('float f = 7 / 2.0;', 'f'), 3.5);
});
test('arduino: // inside a string is not treated as a comment', () => {
  assertEq(runArduinoExpr('String s = "http://x"; // real comment', 's'), 'http://x');
});
test('arduino: #define and binary literals', () => {
  assertEq(runArduinoExpr('#define LED 13\nbyte b = B101;', '[LED, b]'), [13, 5]);
});
test('arduino: arrays and sizeof', () => {
  assertEq(runArduinoExpr('int pins[] = {2, 3, 4};\nint n = sizeof(pins) / sizeof(pins[0]);', 'n'), 3);
});
test('arduino: functions become async and get awaited', () => {
  const js = transpileArduino('void blink(int p) { delay(100); }\nvoid loop() { blink(13); }');
  assert(/async function blink\(p\)/.test(js), 'blink should be async: ' + js);
  assert(/await blink\(13\)/.test(js) && /await delay\(100\)/.test(js), 'calls should be awaited: ' + js);
});
