/* PinSketch — the Arduino / ESP8266 code runner.
 *
 * Security model: a student's code (from a share link, a file or a hand-in) may be hostile.
 * In the browser it never runs in the page. js/mcu.js starts a Web Worker from the source of
 * MCU_RUNTIME below; the worker removes every browser API that can reach storage, the network,
 * other scripts or the page (lockdown), then translates and runs the code. The code can only
 * call the Arduino functions defined in createRunner(), which send small, checked messages to
 * the page (js/mcu.js validates every one). Sign-in tokens and saved data never enter the worker.
 *
 * The Node tests (and tests/index.html) run the same runner in-process with a simulated clock.
 * Everything lives inside MCU_RUNTIME so the worker can be built from its source text, which
 * also works when PinSketch is opened as a file (where Chrome refuses worker script files).
 */
'use strict';

function MCU_RUNTIME() {
  'use strict';
  const CTYPE = '(?:(?:static|const|volatile|unsigned|signed)\\s+)*(?:void|long\\s+long|long|int|short|float|double|bool|boolean|byte|char|String|uint8_t|uint16_t|uint32_t|uint64_t|int8_t|int16_t|int32_t|int64_t|size_t|word|unsigned)\\b(?:\\s*\\*)?';
  const CONTROL_WORDS = new Set(['if', 'for', 'while', 'switch', 'return', 'catch', 'else', 'do', 'sizeof']);
  const SIM_CLASSES = ['LiquidCrystal_I2C', 'ESP8266WebServer', 'WebServer', 'Servo'];
  // functions that wait for the simulator (they become `await f(...)`)
  const ASYNC_API = ['delay', 'delayMicroseconds', 'digitalRead', 'analogRead', 'millis', 'micros'];

  function transpileArduino(src) {
    src = String(src == null ? '' : src);
    if (src.length > 200000) throw new Error('The code is too long (over 200,000 characters).');
    const lits = [];
    let out = '', i = 0;
    // 1) protect string/char literals, drop comments (keep line numbers)
    while (i < src.length) {
      const ch = src[i], nx = src[i + 1];
      if (ch === '/' && nx === '/') { let j = src.indexOf('\n', i); if (j < 0) j = src.length; i = j; continue; }
      if (ch === '/' && nx === '*') { let j = src.indexOf('*/', i + 2); j = j < 0 ? src.length : j + 2; out += src.slice(i, j).replace(/[^\n]/g, ''); i = j; continue; }
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < src.length && src[j] !== ch && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
        j++;
        lits.push(src.slice(i, j));
        out += '__L' + (lits.length - 1) + '__';
        i = j; continue;
      }
      out += ch; i++;
    }
    let s = out;
    // Arduino code never loads other code; refusing `import` keeps the sandbox closed
    if (/\bimport\b/.test(s)) throw new Error('"import" is not part of Arduino code.');
    // integer-typed variable names (so that  x = a / b  truncates like C)
    const INT_T = '(?:(?:static|const|volatile)\\s+)*(?:unsigned\\s+|signed\\s+)?(?:long\\s+long|long|int|short|byte|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|size_t|word|unsigned)';
    const intNames = new Set();
    s.replace(new RegExp('\\b' + INT_T + '\\s+(\\w+)\\s*(?=[=;,)])', 'g'), (m, n) => { intNames.add(n); return m; });
    // 2) preprocessor
    s = s.replace(/^[ \t]*#[ \t]*include.*$/gm, '');
    s = s.replace(/^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+(.+)$/gm, 'const $1 = $2;');
    s = s.replace(/^[ \t]*#.*$/gm, '');
    // 3) C++ lambdas  [](){ ... }
    s = s.replace(/\[\s*[&=]?\s*\]\s*\(\s*\)\s*\{/g, 'async () => {');
    // 4) prototypes
    s = s.replace(new RegExp('^[ \\t]*' + CTYPE + '\\s*(\\w+)\\s*\\(([^)]*)\\)\\s*;', 'gm'), (m, name) => CONTROL_WORDS.has(name) ? m : '');
    // 5) function definitions
    const fnNames = [];
    s = s.replace(new RegExp('(^|[;}\\s])' + CTYPE + '\\s*(\\w+)\\s*\\(([^)]*)\\)\\s*\\{', 'g'), (m, pre, name, params) => {
      if (CONTROL_WORDS.has(name)) return m;
      fnNames.push(name);
      const ps = params.split(',').map(p => {
        p = p.trim(); if (!p || p === 'void') return '';
        let def = '';
        const eq = p.indexOf('='); if (eq >= 0) { def = ' = ' + p.slice(eq + 1).trim(); p = p.slice(0, eq); }
        const nm = p.replace(/[\[\]&*]/g, ' ').trim().split(/\s+/).pop();
        return nm + def;
      }).filter(Boolean);
      return pre + 'async function ' + name + '(' + ps.join(', ') + ') {';
    });
    // 6) object declarations   LiquidCrystal_I2C lcd(0x27,16,2);
    s = s.replace(new RegExp('\\b(' + SIM_CLASSES.join('|') + ')\\s+(\\w+)\\s*(?:\\(([^)]*)\\))?\\s*;', 'g'), (m, cls, nm, args) => `const ${nm} = new ${cls}(${args || ''});`);
    // 7) arrays
    s = s.replace(new RegExp(CTYPE + '\\s*(\\w+)\\s*((?:\\[[^\\]]*\\]\\s*)+)=\\s*\\{', 'g'), 'let $1 = __ARR{');
    let idx;
    while ((idx = s.indexOf('__ARR{')) >= 0) {
      let j = idx + 5, depth = 0, res = '';
      for (; j < s.length; j++) {
        const c = s[j];
        if (c === '{') { depth++; res += '['; }
        else if (c === '}') { depth--; res += ']'; if (depth === 0) { j++; break; } }
        else res += c;
      }
      s = s.slice(0, idx) + res + s.slice(j);
    }
    s = s.replace(new RegExp(CTYPE + '\\s*(\\w+)\\s*\\[[^\\]]*\\]\\s*=', 'g'), 'let $1 =');
    s = s.replace(new RegExp(CTYPE + '\\s*(\\w+)\\s*\\[([^\\]]+)\\]\\s*\\[([^\\]]+)\\]\\s*;', 'g'), 'let $1 = Array.from({length: $2}, () => new Array($3).fill(0));');
    s = s.replace(new RegExp(CTYPE + '\\s*(\\w+)\\s*\\[([^\\]]+)\\]\\s*;', 'g'), 'let $1 = new Array($2).fill(0);');
    // 8) casts and declarations
    s = s.replace(/\(\s*(?:unsigned\s+)?(?:int|long|byte|float|double|char|uint8_t|uint16_t|word)\s*\)/g, '');
    s = s.replace(/\bString\s+(\w+)\s*;/g, 'let $1 = "";');
    const EXPR = '((?:[^;,{()]|\\((?:[^()]|\\([^()]*\\))*\\))+)';
    s = s.replace(new RegExp('\\b' + INT_T + '\\s+(\\w+)\\s*=\\s*' + EXPR + ';', 'g'), (m, n, e) => `let ${n} = __i(${e.trim()});`);
    s = s.replace(new RegExp('\\b' + CTYPE + '\\s*(?=[A-Za-z_]\\w*\\s*(?:[=;,)\\[]|$))', 'gm'), 'let ');
    s = s.replace(/\blet\s+(\w+)\s*;/g, 'let $1 = 0;');
    if (intNames.size) {
      const names = [...intNames].join('|');
      s = s.replace(new RegExp('(?<![\\w.$])(' + names + ')\\s*\\/=\\s*' + EXPR + ';', 'g'), '$1 = __i($1 / ($2));');
      s = s.replace(new RegExp('(?<![\\w.$]|let\\s)(' + names + ')\\s*=(?!=)\\s*' + EXPR + ';', 'g'), '$1 = __i($2);');
    }
    // 9) misc C-isms
    s = s.replace(/sizeof\s*\(\s*(\w+)\s*\)\s*\/\s*sizeof\s*\(\s*\1\s*\[\s*0\s*\]\s*\)/g, '$1.length');
    s = s.replace(/sizeof\s*\(\s*(\w+)\s*\)/g, '$1.length');
    s = s.replace(/\.length\s*\(\s*\)/g, '.length');
    s = s.replace(/\bB([01]{1,8})\b/g, '0b$1');
    s = s.replace(/\b(millis|micros)\(\)\s*\/\s*(\d+)(?![.\d])/g, '__i($1() / $2)'); // unsigned long math
    // 10) await for delays, pin reads, time and user functions
    const asyncNames = [...ASYNC_API, ...fnNames];
    s = s.replace(new RegExp('(?<![\\w.$])(?<!function\\s+)(' + asyncNames.join('|') + ')\\s*\\(', 'g'), 'await $1(');
    s = s.replace(/(?<![\w.$])(\w+)\.handleClient\s*\(/g, 'await $1.handleClient(');
    // 11) let long loops breathe
    const PAR = '(\\((?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*\\))';
    s = s.replace(new RegExp('(?<!\\}\\s*)\\bwhile\\s*' + PAR + '\\s*\\{', 'g'), 'while $1 { await __y();');
    s = s.replace(new RegExp('(?<!\\}\\s*)\\bwhile\\s*' + PAR + '\\s*;', 'g'), 'while $1 { await __y(); }');
    s = s.replace(new RegExp('\\bfor\\s*' + PAR + '\\s*\\{', 'g'), 'for $1 { await __y();');
    s = s.replace(/\bdo\s*\{/g, 'do { await __y();');
    // 12) restore literals
    s = s.replace(/__L(\d+)__/g, (m, k) => lits[+k]);
    return s;
  }

  function fmtNum(x, f) {
    if (typeof x === 'boolean') return x ? '1' : '0';
    if (typeof x !== 'number') return String(x);
    if (Number.isInteger(x)) {
      if (f === 16 || f === 2 || f === 8) return (x >>> 0).toString(f).toUpperCase();
      return String(x);
    }
    return x.toFixed(typeof f === 'number' && f < 8 ? f : 2);
  }

  // Arduino-ish String helpers
  function stringHelpers() {
    if (String.prototype.toInt) return;
    String.prototype.toInt = function () { return parseInt(this, 10) || 0; };
    String.prototype.toFloat = function () { return parseFloat(this) || 0; };
    String.prototype.equals = function (o) { return String(this) === String(o); };
    String.prototype.equalsIgnoreCase = function (o) { return String(this).toLowerCase() === String(o).toLowerCase(); };
    String.prototype.c_str = function () { return String(this); };
  }

  const STOP = { stop: true };
  const AsyncFn = Object.getPrototypeOf(async function () { }).constructor;

  /* The Arduino API the code sees. Everything that touches the circuit goes through
   * host.call (no answer) or host.req (an answer, maybe later); nothing else leaves. */
  function createRunner(host, board, Compile) {
    const isESP = !!board.isESP;
    const call = (op, ...a) => host.call(op, a);
    const req = (op, ...a) => host.req(op, a);
    let serialIn = '', wifiOn = false, server = null, spins = 0;
    const num = x => { x = Number(x); return Number.isFinite(x) ? x : 0; };
    const ipText = '192.168.1.' + (40 + (parseInt(String(board.id || 'c1').slice(1), 10) % 50 || 0));

    const A = {
      HIGH: 1, LOW: 0, INPUT: 'INPUT', OUTPUT: 'OUTPUT', INPUT_PULLUP: 'INPUT_PULLUP',
      LED_BUILTIN: isESP ? 2 : 13, HEX: 16, BIN: 2, OCT: 8, DEC: 10, PI: Math.PI, NULL: null,
      CHANGE: 1, RISING: 3, FALLING: 2, MSBFIRST: 1, LSBFIRST: 0,
      pinMode: (p, m) => call('pinMode', p, m),
      digitalWrite: (p, v) => call('digitalWrite', p, v ? 1 : 0),
      digitalRead: p => req('digitalRead', p),
      analogRead: p => req('analogRead', p),
      analogWrite: (p, v) => call('analogWrite', p, num(v)),
      shiftOut: (dp, cp, order, val) => call('shiftOut', dp, cp, order ? 1 : 0, num(val)),
      tone: (p, f, d) => call('tone', p, num(f), num(d)),
      noTone: p => call('noTone', p),
      delay: ms => req('sleep', num(ms)),
      delayMicroseconds: us => req('sleep', num(us) / 1000),
      millis: () => req('millis'),
      micros: () => req('micros'),
      random: (a, b) => b === undefined ? Math.floor(Math.random() * a) : Math.floor(a + Math.random() * (b - a)),
      randomSeed() { },
      map: (x, a, b, c2, d) => Math.trunc((x - a) * (d - c2) / (b - a) + c2),
      constrain: (x, a, b) => Math.min(b, Math.max(a, x)),
      min: Math.min, max: Math.max, abs: Math.abs, pow: Math.pow, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
      floor: Math.floor, ceil: Math.ceil, round: Math.round, int: x => Math.trunc(Number(x)), float: x => Number(x),
      bitRead: (x, n) => (x >> n) & 1, bit: n => 1 << n, lowByte: x => x & 255, highByte: x => (x >> 8) & 255,
      F: s => s,
      String: (x, f) => (typeof x === 'number' && f !== undefined) ? fmtNum(x, f) : (x === undefined ? '' : (typeof x === 'number' && !Number.isInteger(x) ? x.toFixed(2) : String(x))),
      attachInterrupt() { call('warn', 'attachInterrupt is not simulated — poll the pin in loop() instead.'); }, digitalPinToInterrupt: p => p,
      __i: x => typeof x === 'number' ? Math.trunc(x) : x,
      // inside long loops: now and then let the simulator answer (and stop the code when asked)
      __y: () => { if (++spins >= 2000) { spins = 0; return req('yield'); } },
      Serial: {
        begin() { }, end() { }, flush() { },
        print: (x, f) => call('log', fmtNum(x === undefined ? '' : x, f)),
        println: (x, f) => call('log', fmtNum(x === undefined ? '' : x, f) + '\n'),
        write: x => call('log', typeof x === 'number' ? String.fromCharCode(x) : String(x)),
        available: () => serialIn.length,
        read: () => { if (!serialIn.length) return -1; const ch = serialIn[0]; serialIn = serialIn.slice(1); return ch; },
        peek: () => serialIn.length ? serialIn[0] : -1,
        readString: () => { const s = serialIn; serialIn = ''; return s; },
        readStringUntil: ch => { const k = serialIn.indexOf(ch); let s; if (k < 0) { s = serialIn; serialIn = ''; } else { s = serialIn.slice(0, k); serialIn = serialIn.slice(k + 1); } return s; },
        parseInt: () => { const m = /-?\d+/.exec(serialIn); if (!m) { serialIn = ''; return 0; } serialIn = serialIn.slice(m.index + m[0].length); return parseInt(m[0], 10); },
        parseFloat: () => { const m = /-?\d+(\.\d+)?/.exec(serialIn); if (!m) { serialIn = ''; return 0; } serialIn = serialIn.slice(m.index + m[0].length); return parseFloat(m[0]); },
      },
      Wire: { begin() { }, beginTransmission() { }, endTransmission: () => 0, write() { } },
    };
    A.LiquidCrystal_I2C = class {
      constructor() { this.cx = 0; this.cy = 0; }
      init() { call('lcd', 'init'); this.cx = this.cy = 0; }
      begin() { this.init(); }
      backlight() { call('lcd', 'bl', 1); }
      noBacklight() { call('lcd', 'bl', 0); }
      clear() { call('lcd', 'clear'); this.cx = this.cy = 0; }
      home() { this.cx = this.cy = 0; }
      setCursor(col, row) { this.cx = num(col); this.cy = num(row); }
      print(x, f) {
        const t = [...fmtNum(x === undefined ? '' : x, f)].filter(ch => ch !== '\n' && ch !== '\r');
        call('lcd', 'print', this.cx, this.cy, t.join(''));
        this.cx += t.length;
      }
      write(ch) { this.print(typeof ch === 'number' ? String.fromCharCode(ch) : ch); }
      display() { } noDisplay() { } cursor() { } noCursor() { } blink() { } noBlink() { }
      scrollDisplayLeft() { call('lcd', 'left'); }
      scrollDisplayRight() { call('lcd', 'right'); }
    };
    A.Servo = class { attach() { call('warn', 'Servo is not simulated in this version.'); } write() { } read() { return 0; } };
    if (!isESP) Object.assign(A, { A0: 14, A1: 15, A2: 16, A3: 17, A4: 18, A5: 19, SDA: 18, SCL: 19 });
    if (isESP) {
      Object.assign(A, board.consts || {}, { WL_IDLE_STATUS: 0, WL_NO_SSID_AVAIL: 1, WL_CONNECTED: 3, WL_CONNECT_FAILED: 4, WL_DISCONNECTED: 6, WIFI_STA: 1, WIFI_AP: 2, WIFI_AP_STA: 3, HTTP_GET: 1, HTTP_POST: 3 });
      const ip = { toString: () => ipText }, apIp = { toString: () => '192.168.4.1' };
      A.WiFi = {
        ssid: '',
        mode() { }, hostname() { }, setAutoReconnect() { }, persistent() { },
        begin(ssid) { this.ssid = String(ssid || ''); call('wifiBegin'); },
        status() { return wifiOn ? 3 : 6; },
        isConnected() { return wifiOn; },
        localIP: () => ip, softAP(ssid) { this.ssid = ssid; wifiOn = true; call('softAP'); return true; }, softAPIP: () => apIp,
        SSID() { return this.ssid; }, RSSI: () => -48 - Math.floor(Math.random() * 6), macAddress: () => '5C:CF:7F:12:34:56',
        disconnect() { wifiOn = false; call('wifiOff'); },
      };
      const Server = class {
        constructor(port) { this.port = port || 80; this.routes = {}; this.q = []; this.cur = null; this.started = false; server = this; }
        on(path, a, b) { this.routes[path] = typeof a === 'function' ? a : b; }
        onNotFound(h) { this.nf = h; }
        begin() { this.started = true; call('serverBegin'); }
        close() { this.started = false; call('serverClose'); }
        async handleClient() {
          const r = this.q.shift();
          if (!r) return;
          this.cur = r;
          try {
            const h = Object.prototype.hasOwnProperty.call(this.routes, r.path) ? this.routes[r.path] : null;
            if (h) await h(); else if (this.nf) await this.nf(); else this.send(404, 'text/plain', 'Not found: ' + r.path);
          } finally {
            if (!r.done) this.send(500, 'text/plain', 'The handler for ' + r.path + ' did not call server.send()');
            this.cur = null;
          }
        }
        send(code, type, body) { if (!this.cur || this.cur.done) return; this.cur.done = true; call('httpReply', this.cur.rid, num(code), String(type || ''), body === undefined ? '' : String(body)); }
        sendHeader() { }
        arg(n) { return this.cur && Object.prototype.hasOwnProperty.call(this.cur.args, n) ? this.cur.args[n] : ''; }
        hasArg(n) { return !!(this.cur && Object.prototype.hasOwnProperty.call(this.cur.args, n)); }
        args() { return this.cur ? Object.keys(this.cur.args).length : 0; }
        uri() { return this.cur ? this.cur.path : ''; }
        method() { return 1; }
      };
      A.ESP8266WebServer = Server; A.WebServer = Server;
      A.ESP = { restart() { }, getChipId: () => 0x123456, getFreeHeap: () => 41234 };
    }

    return {
      async start(code) {
        stringHelpers();
        let js;
        try { js = transpileArduino(code); } catch (e) { call('compileError', e.message); return; }
        const names = Object.keys(A);
        let fn;
        try { fn = new Compile(...names, js + '\n;return [typeof setup === "function" ? setup : null, typeof loop === "function" ? loop : null];'); }
        catch (e) { call('compileError', e.message + '\n(check brackets, semicolons and spelling)'); return; }
        call('started');
        try {
          const [setup, loop] = await fn(...names.map(n => A[n]));
          if (!setup && !loop) call('note', 'No setup() or loop() found.\n');
          if (setup) await setup();
          while (loop) { await loop(); await req('loop'); }
          await req('end');
        } catch (e) {
          if (e !== STOP) { call('runtimeError', String(e && e.message ? e.message : e)); try { await req('end'); } catch (e2) { /* stopped */ } }
        }
      },
      serial(text) { serialIn += String(text); if (serialIn.length > 10000) serialIn = serialIn.slice(-10000); },
      http(rid, path, args) {
        if (!server || !server.started) { call('httpReply', rid, 0, '', 'Server not started'); return; }
        const clean = Object.create(null);
        for (const k of Object.keys(args || {}).slice(0, 50)) clean[String(k).slice(0, 100)] = String(args[k]).slice(0, 2000);
        server.q.push({ rid, path: String(path).slice(0, 500), args: clean, done: false });
      },
      wifi(on) { wifiOn = !!on; },
    };
  }

  /* Remove everything from the worker except plain JavaScript, so code cannot reach storage,
   * the network, other scripts, or build new code from text. Runs before any student code. */
  function lockdown(g) {
    const KEEP = new Set(['Object', 'Array', 'Number', 'Boolean', 'String', 'Symbol', 'BigInt', 'Math', 'JSON', 'Date', 'RegExp', 'Promise',
      'Map', 'Set', 'WeakMap', 'WeakSet', 'WeakRef', 'FinalizationRegistry', 'Proxy', 'Reflect', 'Intl', 'Iterator',
      'Error', 'AggregateError', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError',
      'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Atomics', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
      'Int32Array', 'Uint32Array', 'Float16Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
      'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'Infinity', 'NaN', 'undefined', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
      'escape', 'unescape', 'globalThis', 'self', 'console', 'constructor']);
    const kill = (o, k) => {
      try { if (delete o[k]) return; } catch (e) { /* not deletable */ }
      try { Object.defineProperty(o, k, { value: undefined, writable: false, configurable: false }); } catch (e) { /* read-only: checked below */ }
    };
    for (let o = g; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
      for (const k of Object.getOwnPropertyNames(o)) if (!KEEP.has(k)) kill(o, k);
      for (const k of Object.getOwnPropertySymbols(o)) if (k !== Symbol.toStringTag) kill(o, k);
    }
    // no way back to "run this text as code"
    for (const F of [function () { }, async function () { }, function* () { }, async function* () { }]) {
      Object.defineProperty(Object.getPrototypeOf(F), 'constructor', { value: undefined, writable: false, configurable: false });
    }
  }

  // the worker's side of the messages (see MCU in js/mcu.js for the page's side)
  function workerMain(g) {
    const post = g.postMessage.bind(g), listen = g.addEventListener.bind(g);
    lockdown(g);
    let runner = null, seq = 0, buf = [];
    const waiting = new Map();
    const host = {
      call(op, a) { buf.push([op, a]); },
      req(op, a) {
        return new Promise(res => { const id = ++seq; waiting.set(id, res); const c = buf; buf = []; post({ t: 'b', c, id, op, a }); });
      },
    };
    listen('message', e => {
      const m = e.data;
      if (!m || typeof m !== 'object') return;
      if (m.t === 'start' && !runner) {
        runner = createRunner(host, m.board || {}, AsyncFn);
        runner.start(String(m.code || '')).then(() => { if (buf.length) { const c = buf; buf = []; post({ t: 'b', c }); } });
      } else if (m.t === 'r') { const r = waiting.get(m.id); if (r) { waiting.delete(m.id); r(m.v); } }
      else if (runner && m.t === 'serial') runner.serial(m.s);
      else if (runner && m.t === 'http') runner.http(m.rid, m.path, m.args);
      else if (runner && m.t === 'wifi') runner.wifi(m.on);
    });
  }

  return { transpileArduino, fmtNum, createRunner, lockdown, workerMain, stringHelpers, STOP, AsyncFn };
}

const MCU_RT = MCU_RUNTIME();
const { transpileArduino, AsyncFn } = MCU_RT;
MCU_RT.stringHelpers();

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { MCU_RUNTIME, MCU_RT, transpileArduino, AsyncFn });
