import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../ui/app.js', import.meta.url), 'utf8');
let now = 100000, calls = 0, fail = true, finish;
const context = vm.createContext({
  Date: class extends Date { static now() { return now; } },
  window: {__TAURI__: {core: {invoke: async () => {
    calls++;
    if (fail) throw Error('offline');
    return new Promise(resolve => { finish = () => resolve('{"providers":[]}'); });
  }}}},
});
vm.runInContext(src.replace(/init\(\);\s*$/, '') + '\nrenderDonut = () => {};', context);
const load = context.loadDonutData;
await load();
now += 2000;
await load();
assert.equal(calls, 1);
now += 60000;
await load();
assert.equal(calls, 2);
fail = false;
const first = load(true);
const resolveFirst = finish;
const duplicate = load(true);
assert.equal(calls, 3);
vm.runInContext("donutRange = '7d'", context);
const other = load();
assert.equal(calls, 4);
finish();
resolveFirst();
await Promise.all([first, duplicate, other]);
await load();
assert.equal(calls, 4);
