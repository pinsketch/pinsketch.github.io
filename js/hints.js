/* PinSketch — plain-language hints
 * Turns what the solver already knows (shorts, burnt parts, missing power, reversed parts,
 * unconnected gate inputs) into short explanations a beginner can act on.
 * diagnose(circ, solver, extra) -> [{ kind: 'error' | 'warn' | 'info', text, comp }]
 * Texts are plain strings: show them with textContent, not innerHTML.
 */
'use strict';

function partName(c) {
  const d = PARTS[c.type], base = d.short || d.name;
  const lbl = c.props && typeof c.props.label === 'string' && c.props.label.trim();
  return lbl ? `${base} "${lbl}"` : base;
}
function roundV(v) { return Math.round(v * 10) / 10; }
function powerPins(c) {
  const names = PARTS[c.type].pinNames; if (!names) return null;
  const vcc = names.findIndex(n => /^(VCC|VDD)/.test(n)), gnd = names.findIndex(n => /^(GND|VSS)/.test(n));
  return vcc < 0 || gnd < 0 ? null : { vcc: String(vcc + 1), gnd: String(gnd + 1) };
}

function diagnose(circ, S, extra) {
  const out = [];
  if (!S || !S.uf) return out;
  const add = (kind, text, comp) => out.push({ kind, text, comp: comp || null });

  // how many points share each net, to tell "connected to something" from "not connected"
  const netSize = new Map();
  for (const k of S.connPts) { const r = S.uf.find(k); netSize.set(r, (netSize.get(r) || 0) + 1); }
  const used = (c, pin) => { const r = S.root(c, pin); return r !== null && (netSize.get(r) || 0) > 1; };
  // real connections on each net: wire ends and legs of parts (breadboard holes alone don't count)
  const links = new Map(), bump = k => { const r = S.uf.find(k); links.set(r, (links.get(r) || 0) + 1); };
  for (const w of circ.wires) for (const p of [w.pts[0], w.pts[w.pts.length - 1]]) bump(pkey(p[0], p[1]));
  for (const c of circ.comps) if (!PARTS[c.type].groups) for (const k of Object.values(c._pk || {})) bump(k);
  const attached = (c, pin) => { const r = S.root(c, pin); return r !== null && (links.get(r) || 0) > 1; };

  /* ---- short circuits ---- */
  for (const [r, n] of S.vals) {
    if (n.v !== 'X') continue;
    const dp = (S.drv && S.drv.get(r)) || {}, hi = dp.hiC, lo = dp.loC;
    if (hi && hi === lo) add('error', `Short circuit: the ${partName(hi)}'s + and − are joined with nothing in between, so a huge current would flow. Put a bulb, a motor or an LED with a resistor in the loop.`, hi);
    else if (hi && lo) add('error', `Short circuit: the ${partName(hi)} pushes this wire HIGH while the ${partName(lo)} pulls it LOW. Two outputs must never be joined. Remove one of the wires.`, hi);
    else add('error', 'Short circuit: a HIGH and a LOW are connected directly. Look for the magenta wire.', hi || lo);
  }

  if (S.oscillating) add('warn', 'The circuit never settles: an output feeds back into its own input through an odd number of inverters, so it keeps flipping. Break the loop or add a latch.');

  for (const c of circ.comps) {
    const d = PARTS[c.type], v = c.vis || {};
    /* ---- burnt parts ---- */
    if (v.burnt) {
      if (c.type === 'bulb') add('error', `The ${partName(c)} burnt out: it is rated for ${+c.props.rated || 5} V but the battery gives ${roundV(S.vmax || 0)} V. Use a lower battery voltage, or a bulb rated for more.`, c);
      else if (d.pinNames) {
        const max = d.maxV || (c.type === 'ne555' ? 16 : 6);
        add('error', `The ${partName(c)} burnt out: its supply is ${roundV(c.st.vv || c.st.vcc || S.vmax || 0)} V but it only works up to ${max} V. Use a 5 V supply.`, c);
      } else add('error', `The ${partName(c)} burnt out: the voltage is too high for it.`, c);
      continue;
    }
    /* ---- chips without power ---- */
    if (d.pinNames && v.pw === false) {
      const pp = powerPins(c), miss = [];
      if (pp) {
        if (S.v(c, pp.vcc) !== 1) miss.push(`pin ${pp.vcc} (VCC) to +`);
        if (S.v(c, pp.gnd) !== 0) miss.push(`pin ${pp.gnd} (GND) to −`);
      }
      add('warn', `The ${partName(c)} has no power, so it does nothing. ${miss.length ? 'Connect ' + miss.join(' and ') + '.' : 'Connect its VCC pin to + and its GND pin to −.'}`, c);
      continue;
    }
    /* ---- parts that only work one way round ---- */
    if (c.type === 'led' || c.type === 'buzzer') {
      const [p, n] = c.type === 'led' ? ['A', 'K'] : ['P', 'N'];
      if (S.v(c, p) === 0 && S.v(c, n) === 1)
        add('warn', `The ${partName(c)} is the wrong way round: its + leg${c.type === 'led' ? ' (the long leg, anode)' : ''} is on the − side, so no current can flow. Swap its two legs.`, c);
    }
    if (c.type === 'capacitor' && (c.st.vc || 0) < -0.5)
      add('warn', `The ${partName(c)} is connected backwards: its + leg must go to the + side. A real electrolytic capacitor can burst when reversed.`, c);
    /* ---- beginner gates with an unconnected input ---- */
    if (/^g_/.test(c.type)) {
      const ins = pinsOf(c).map(p => p.n).filter(n => n !== 'Y');
      const active = used(c, 'Y') || ins.some(n => S.net(c, n));
      if (active) for (const n of ins) if (!S.net(c, n))
        add('info', `Input ${n} of the ${partName(c)} is not connected. Here it counts as 0 (LOW), but on a real chip an unconnected input floats and behaves randomly. Connect it to a logic input, a switch, + or −.`, c);
    }
    /* ---- 74HC gate chips: a used gate with an input left unconnected ---- */
    if (d.pinNames && v.pw && d.pinNames.every(n => /^(\d[ABY]|VCC|GND)$/.test(n))) {
      d.pinNames.forEach((name, i) => {
        const m = /^(\d)[AB]$/.exec(name); if (!m) return;
        const outPin = String(d.pinNames.indexOf(m[1] + 'Y') + 1), pin = String(i + 1);
        if (attached(c, outPin) && !attached(c, pin))
          add('info', `Pin ${pin} (${name}) of the ${partName(c)} is not connected, but its gate's output (pin ${outPin}) is in use. PinSketch reads it as LOW, but a real 74HC input left open floats and switches randomly. Connect it to + or −, or to a switch.`, c);
      });
    }
  }

  for (const h of extra || []) add(h.kind || 'warn', h.text, h.comp);
  const rank = { error: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind]);
}

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { diagnose, partName });
