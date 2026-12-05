// Runs the tests in Node:  node tests/run-node.js
// Loads the same files as tests/index.html into one shared scope, like <script> tags do.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const root = path.join(__dirname, '..');
const files = ['js/core.js', 'js/parts.js', 'js/mcu.js', 'js/demos.js', 'js/share.js', 'js/goals.js', 'js/hints.js', 'tests/harness.js', 'tests/specs.js'];
const src = files.map(f => fs.readFileSync(path.join(root, f), 'utf8').replace(/^'use strict';$/m, '')).join('\n;\n')
  + '\n;runTests(globalThis.__report);';

let failed = 0, total = 0;
const ctx = vm.createContext({
  console, performance, setTimeout, clearTimeout, TextEncoder, TextDecoder, URL,
  __report: r => { total++; if (!r.ok) { failed++; console.log('✘ ' + r.name + '\n    ' + r.error); } },
});
ctx.globalThis = ctx;
vm.runInContext('"use strict";\n' + src, ctx, { filename: 'pinsketch-tests.js' });
console.log(`\n${total - failed} / ${total} passed` + (failed ? `, ${failed} failed` : ''));
process.exit(failed ? 1 : 0);
