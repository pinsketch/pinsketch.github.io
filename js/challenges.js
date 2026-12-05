/* PinSketch — weekly challenges ("build it yourself")
 * A challenge is a lesson (in DEMOS, with challenge: true) that starts almost empty: only the
 * labelled inputs and outputs are placed. Its goals check what the circuit DOES (truth tables,
 * brightness), not how it looks, so any working design passes. Rule goals ("only NAND gates")
 * give a stretch target. Each goal's solve() builds a working answer, so the tests prove every
 * challenge can be solved. Load after demos.js and goals.js.
 */
'use strict';

// the week the challenge rotation starts (a Monday); one beginner + one advanced challenge per week
const CHALLENGE_EPOCH = Date.UTC(2026, 11, 7);
function weeklyChallenge(level, now) {
  const list = DEMOS.filter(d => d.challenge && d.level === level);
  if (!list.length) return null;
  const w = Math.floor(((now === undefined ? Date.now() : now) - CHALLENGE_EPOCH) / (7 * 864e5));
  return list[((w % list.length) + list.length) % list.length];
}

/* ---------- helpers for starting circuits and for the tests' solutions ---------- */
const CH_IN_X = 4, CH_OUT_X = 34;
function chInputs(b, labels) { labels.forEach((l, i) => b.add('logicin', CH_IN_X, 2 + i * 5, { label: l })); }
function chOutput(b, label, y) { b.add('probe', CH_OUT_X, y === undefined ? 7 : y, { label }); }
// tests only: add a part and wire pins together
const chPart = (s, type, x, y, props) => s.circ.addComp(type, x, y, props);
const chPin = (s, ref, pin) => { const c = typeof ref === 'string' ? s.circ.comps.find(k => k.props.label === ref) : ref; return pinWorld(c, pinByName(c, pin)); };
const chWire = (s, a, pa, b, pb) => s.circ.addWire([chPin(s, a, pa), chPin(s, b, pb)]);
const chGate = (s, type, x, y, inA, inB) => { // inA/inB: [ref, pin]
  const g = chPart(s, type, x, y);
  chWire(s, inA[0], inA[1], g, 'A');
  if (inB) chWire(s, inB[0], inB[1], g, 'B');
  return g;
};
const BUILD_TIP = '<p class="tip">Turn on <b>✏️ Edit</b> (E), drag gates from <b>🧩 Parts</b>, and drag from pin to pin to wire them. Your goals tick themselves when the circuit works for <i>every</i> input combination. Stuck? The <b>🔢 Truth table</b> tab shows what your circuit does.</p>';

function challenge(d) { demo(Object.assign({ challenge: true }, d)); LESSON_GOALS[d.id] = d.goals; delete d.goals; }

/* ============================== BEGINNER ============================== */
challenge({
  id: 'c-parallel', level: 'beginner', title: 'Challenge: two bright bulbs', desc: 'One switch, two bulbs, both at full brightness',
  info: `<h3>⭐ Challenge: two bright bulbs</h3>
  <p>Wire the battery, the switch and the two bulbs so that <b>the switch turns both bulbs on and off</b>, and both shine at <b>full brightness</b>.</p>
  <p>Hint: think back to lesson 2, <i>Series vs parallel</i>.</p>${BUILD_TIP}`,
  build: b => {
    b.add('battery', 4, 6); b.add('switch', 9, 2, { label: 'Switch' });
    b.add('bulb', 18, 2, { label: 'Bulb 1' }); b.add('bulb', 18, 8, { label: 'Bulb 2' });
    b.note(4, -2, 'Wire it up: one switch controls both bulbs');
  },
  goals: [
    { text: 'The switch turns BOTH bulbs on and off.', check: g => g.truth(['Switch'], ['Bulb 1', 'Bulb 2'], s => [s, s]),
      solve: s => { // a series answer: passes goal 1 only
        const bat = s.find('battery');
        chWire(s, bat, '+', 'Switch', 'A'); chWire(s, 'Switch', 'B', 'Bulb 1', 'A'); chWire(s, 'Bulb 1', 'B', 'Bulb 2', 'A'); chWire(s, 'Bulb 2', 'B', bat, '-'); s.run();
      } },
    { text: 'Both bulbs shine at FULL brightness when the switch is on.', check: g => g.withInputs({ Switch: 1 }, () => ['Bulb 1', 'Bulb 2'].every(l => g.level(g.outputPart(l)) >= 0.9)) && g.truth(['Switch'], ['Bulb 1', 'Bulb 2'], s => [s, s]),
      solve: s => { // rewire in parallel
        s.circ.wires.slice().forEach(w => s.circ.remove(w));
        const bat = s.find('battery');
        chWire(s, bat, '+', 'Switch', 'A'); chWire(s, 'Switch', 'B', 'Bulb 1', 'A'); chWire(s, 'Switch', 'B', 'Bulb 2', 'A');
        chWire(s, 'Bulb 1', 'B', bat, '-'); chWire(s, 'Bulb 2', 'B', bat, '-'); s.run();
      } },
  ],
});

challenge({
  id: 'c-alarm', level: 'beginner', title: 'Challenge: burglar alarm', desc: 'Armed AND (door OR window)',
  info: `<h3>⭐ Challenge: burglar alarm</h3>
  <p>The <b>Alarm</b> lamp must light only when the alarm is <b>Armed</b> and the <b>Door</b> or the <b>Window</b> (or both) is open.</p>
  <ul><li>Armed = 0: the alarm never sounds.</li><li>Armed = 1: it sounds if Door = 1 or Window = 1.</li></ul>${BUILD_TIP}`,
  build: b => { chInputs(b, ['Armed', 'Door', 'Window']); chOutput(b, 'Alarm'); },
  goals: [
    { text: 'Alarm = Armed AND (Door OR Window), for all 8 combinations.', check: g => g.truth(['Armed', 'Door', 'Window'], ['Alarm'], (a, d, w) => a && (d || w)),
      solve: s => { const o = chGate(s, 'g_or', 12, 6, ['Door', 'Y'], ['Window', 'Y']); const a = chGate(s, 'g_and', 22, 3, ['Armed', 'Y'], [o, 'Y']); chWire(s, a, 'Y', 'Alarm', 'A'); s.run(); } },
    { text: 'Bonus: use only 2 gates.', check: g => g.gates().length <= 2 && g.truth(['Armed', 'Door', 'Window'], ['Alarm'], (a, d, w) => a && (d || w)), solve: s => s.run() },
  ],
});

challenge({
  id: 'c-majority', level: 'beginner', title: 'Challenge: majority vote', desc: 'Light up when at least 2 of 3 vote yes',
  info: `<h3>⭐ Challenge: majority vote</h3>
  <p>Three judges vote with <b>A</b>, <b>B</b> and <b>C</b>. The <b>Pass</b> lamp lights when <b>at least two</b> of them vote 1.</p>
  <p>Hint: "at least two" means A and B, or B and C, or A and C.</p>${BUILD_TIP}`,
  build: b => { chInputs(b, ['A', 'B', 'C']); chOutput(b, 'Pass'); },
  goals: [
    { text: 'Pass = 1 when two or three inputs are 1, for all 8 combinations.', check: g => g.truth(['A', 'B', 'C'], ['Pass'], (a, b, c) => a + b + c >= 2),
      solve: s => {
        const ab = chGate(s, 'g_and', 12, 1, ['A', 'Y'], ['B', 'Y']), bc = chGate(s, 'g_and', 12, 7, ['B', 'Y'], ['C', 'Y']), ac = chGate(s, 'g_and', 12, 13, ['A', 'Y'], ['C', 'Y']);
        const o1 = chGate(s, 'g_or', 20, 3, [ab, 'Y'], [bc, 'Y']), o2 = chGate(s, 'g_or', 27, 6, [o1, 'Y'], [ac, 'Y']);
        chWire(s, o2, 'Y', 'Pass', 'A'); s.run();
      } },
    { text: 'Bonus: use 5 gates or fewer.', check: g => g.gates().length <= 5 && g.truth(['A', 'B', 'C'], ['Pass'], (a, b, c) => a + b + c >= 2), solve: s => s.run() },
  ],
});

challenge({
  id: 'c-2way', level: 'beginner', title: 'Challenge: staircase light', desc: 'Two switches, either one flips the light',
  info: `<h3>⭐ Challenge: staircase light</h3>
  <p>A staircase light has one switch <b>Down</b>stairs and one <b>Up</b>stairs. Flipping <i>either</i> switch must change the <b>Light</b>.</p>
  <p>That is XOR, but here you may only use <b>AND</b>, <b>OR</b> and <b>NOT</b> gates. Hint: Light = (Down AND NOT Up) OR (NOT Down AND Up).</p>${BUILD_TIP}`,
  build: b => { chInputs(b, ['Down', 'Up']); chOutput(b, 'Light', 5); },
  goals: [
    { text: 'Flipping either switch changes the Light (all 4 combinations).', check: g => g.truth(['Down', 'Up'], ['Light'], (d, u) => d !== u),
      solve: s => {
        const nd = chGate(s, 'g_not', 10, 9, ['Down', 'Y']), nu = chGate(s, 'g_not', 10, 13, ['Up', 'Y']);
        const a1 = chGate(s, 'g_and', 18, 1, ['Down', 'Y'], [nu, 'Y']), a2 = chGate(s, 'g_and', 18, 9, [nd, 'Y'], ['Up', 'Y']);
        const o = chGate(s, 'g_or', 26, 4, [a1, 'Y'], [a2, 'Y']); chWire(s, o, 'Y', 'Light', 'A'); s.run();
      } },
    { text: 'Use only AND, OR and NOT gates (no XOR, XNOR, NAND or NOR).', check: g => g.onlyGates(['g_and', 'g_or', 'g_not']) && g.truth(['Down', 'Up'], ['Light'], (d, u) => d !== u), solve: s => s.run() },
  ],
});

challenge({
  id: 'c-xor-nand', level: 'beginner', title: 'Challenge: XOR from NAND', desc: 'Build XOR with only NAND gates',
  info: `<h3>⭐ Challenge: XOR from NAND only</h3>
  <p>Make <b>Y = A XOR B</b> (Y is 1 when the inputs are different) using <b>only NAND gates</b>. Lesson 10 showed that NAND can build every gate.</p>
  <p>Expert target: it can be done with just <b>4</b> NAND gates.</p>${BUILD_TIP}`,
  build: b => { chInputs(b, ['A', 'B']); chOutput(b, 'Y', 5); },
  goals: [
    { text: 'Y = A XOR B for all 4 combinations.', check: g => g.truth(['A', 'B'], ['Y'], (a, b) => a !== b),
      solve: s => {
        const n1 = chGate(s, 'g_nand', 10, 4, ['A', 'Y'], ['B', 'Y']);
        const n2 = chGate(s, 'g_nand', 18, 1, ['A', 'Y'], [n1, 'Y']), n3 = chGate(s, 'g_nand', 18, 8, [n1, 'Y'], ['B', 'Y']);
        const n4 = chGate(s, 'g_nand', 26, 4, [n2, 'Y'], [n3, 'Y']); chWire(s, n4, 'Y', 'Y', 'A'); s.run();
      } },
    { text: 'Use only NAND gates.', check: g => g.onlyGates(['g_nand']) && g.truth(['A', 'B'], ['Y'], (a, b) => a !== b), solve: s => s.run() },
    { text: 'Expert: only 4 NAND gates.', check: g => g.onlyGates(['g_nand']) && g.gates().length <= 4 && g.truth(['A', 'B'], ['Y'], (a, b) => a !== b), solve: s => s.run() },
  ],
});

/* ============================== ADVANCED ============================== */
challenge({
  id: 'c-led', level: 'advanced', title: 'Challenge: safe LED', desc: 'Put an LED and its resistor on the breadboard',
  info: `<h3>⭐ Challenge: a safe LED</h3>
  <p>The breadboard rails are powered. Move the <b>LED</b> and the <b>resistor</b> onto the board and wire them so the LED lights, with the resistor <b>in series</b> to limit the current.</p>
  <ul><li>The LED's long leg (anode, A) must face the <b>+</b> side.</li><li>Each column of 5 holes is connected inside the board.</li></ul>${BUILD_TIP}`,
  build: b => {
    const bb = b.add('breadboard', 0, 0, { cols: 30 }); bbPower(b, bb);
    b.add('led', 8, 24, { color: 'green', label: 'LED' }); b.add('resistor', 14, 24, { ohms: '330' });
    b.note(6, 21, 'Move these onto the breadboard ↓');
  },
  goals: [
    { text: 'Make the LED light.', check: g => g.lit('led', 'LED'),
      solve: s => {
        const bb = s.find('breadboard'), led = s.find('led'), r = s.find('resistor');
        const H = (row, col) => [bb.x + col + 1, bb.y + BB_ROWS[row]], R = (rail, col) => [bb.x + col + 1, bb.y + BB_RAILS[rail]];
        [led.x, led.y] = H('e', 10); [r.x, r.y] = H('d', 11);
        s.circ.addWire([R('t+', 10), H('a', 10)]); s.circ.addWire([H('a', 15), R('t-', 15)]); s.run();
      } },
    { text: 'The resistor is in series with the LED, protecting it.', check: g => { const l = g.outputPart('LED'); return g.isLit(l) && g.parts('resistor').some(r => ['A', 'K'].some(p => g.connected(l, p, r, 'A') || g.connected(l, p, r, 'B'))); }, solve: s => s.run() },
  ],
});

challenge({
  id: 'c-and-chip', level: 'advanced', title: 'Challenge: wire the 74HC08', desc: 'Connect DIP switches, chip and LED yourself',
  info: `<h3>⭐ Challenge: wire a logic chip</h3>
  <p>The 74HC08 (four AND gates) is powered and the LED is ready. Add the <b>three signal wires</b> so that the LED shows <b>DIP 1 AND DIP 2</b>.</p>
  <ul><li>Gate 1 uses pin 1 (1A), pin 2 (1B) and output pin 3 (1Y).</li><li>Hover over a pin or a hole to see what it is.</li></ul>${BUILD_TIP}`,
  build: b => {
    // the 74HC08 lesson without the wires that touch chip pins 1, 2 and 3
    const full = buildDemo(DEMOS.find(d => d.id === 'a-and')), S = new Solver(full); S.run();
    const ic = full.comps.find(c => c.type === 'ic7408'), sig = ['1', '2', '3'].map(p => S.root(ic, p));
    for (const c of full.comps) b.add(c.type, c.x, c.y, clone(c.props), c.rot);
    for (const w of full.wires) if (!sig.includes(S.uf.find(pkey(...w.pts[0]))) && !sig.includes(S.uf.find(pkey(...w.pts[w.pts.length - 1])))) b.circ.addWire(w.pts, w.color);
    for (const n of b.circ.comps.filter(c => c.type === 'note')) n.props.text = 'Add 3 wires: DIP 1 → pin 1, DIP 2 → pin 2, pin 3 → LED';
  },
  goals: [
    { text: 'The LED shows DIP 1 AND DIP 2 for all 4 switch settings.', check: g => g.truth([{ dip: 0, sw: 0 }, { dip: 0, sw: 1 }], ['Y'], (a, b) => a && b),
      solve: s => { // copy the missing wires from the full lesson
        const have = new Set(s.circ.wires.map(w => JSON.stringify(w.pts)));
        for (const w of buildDemo(DEMOS.find(d => d.id === 'a-and')).wires) if (!have.has(JSON.stringify(w.pts))) s.circ.addWire(w.pts, w.color);
        s.run();
      } },
  ],
});

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { weeklyChallenge, CHALLENGE_EPOCH });
