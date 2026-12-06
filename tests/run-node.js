// Runs the tests in Node:  node tests/run-node.js
// Loads the same files as tests/index.html into one shared scope, like <script> tags do.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const root = path.join(__dirname, '..');
const files = ['js/core.js', 'js/parts.js', 'js/mcu-run.js', 'js/mcu.js', 'js/demos.js', 'js/videos.js', 'js/share.js', 'js/goals.js', 'js/challenges.js', 'js/hints.js', 'js/progress.js', 'js/account.js', 'js/classes.js', 'tests/harness.js', 'tests/specs.js'];
const src = files.map(f => fs.readFileSync(path.join(root, f), 'utf8').replace(/^'use strict';$/m, '')).join('\n;\n')
  + '\n;runTests(globalThis.__report).then(globalThis.__done);';

let failed = 0, total = 0;
const ctx = vm.createContext({
  console, performance, setTimeout, clearTimeout, TextEncoder, TextDecoder, URL, URLSearchParams,
  __read: f => fs.readFileSync(path.join(root, f), 'utf8'), // Node only: lets tests check files such as subtitles
  __report: r => { total++; if (!r.ok) { failed++; console.log('✘ ' + r.name + '\n    ' + r.error); } },
  __done: () => {
    console.log(`\n${total - failed} / ${total} passed` + (failed ? `, ${failed} failed` : ''));
    process.exit(failed ? 1 : 0);
  },
});
ctx.globalThis = ctx;
vm.runInContext('"use strict";\n' + src, ctx, { filename: 'pinsketch-tests.js' });
