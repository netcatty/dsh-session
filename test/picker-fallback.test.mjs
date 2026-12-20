import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

function loadPlugin() {
  let definition;
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { definition = value; } } },
    console,
    EventTarget,
    Event,
  }, { filename: 'dsh-session-client.js' });
  assert.equal(definition?.id, '@netcatty/dsh-session');
  const stubs = new Proxy({ Fragment: Symbol('Fragment'), Component: class {}, PureComponent: class {} }, {
    get(target, key) {
      if (key in target) return target[key];
      return key === 'createElement' ? () => null : () => {};
    },
  });
  const plugin = definition.factory(() => stubs);
  assert.equal(plugin.name, 'dsh-session');
  assert.deepEqual([...plugin.inject], ['slots']);
  return plugin;
}

test('native directory picker cancel or empty result stays put without opening fallback', async () => {
  const { pickOrFallback } = loadPlugin().__test;
  for (const picked of [null, undefined, '', '   ']) {
    let fallbacks = 0;
    const outcome = await pickOrFallback(async () => picked, async () => { fallbacks += 1; });
    assert.equal(outcome.status, 'dismissed');
    assert.equal(fallbacks, 0, `picker result ${JSON.stringify(picked)} must not trigger browse fallback`);
  }
});

test('native directory picker returns the chosen path unchanged', async () => {
  const { pickOrFallback } = loadPlugin().__test;
  const selected = 'D:\\workspace\\demo';
  let fallbacks = 0;
  const outcome = await pickOrFallback(async () => selected, async () => { fallbacks += 1; });
  assert.equal(outcome.status, 'picked');
  assert.equal(outcome.path, selected);
  assert.equal(fallbacks, 0);
});

test('only a picker failure falls back to the built-in directory browser', async () => {
  const { pickOrFallback } = loadPlugin().__test;
  const fallbackArgs = [];
  const outcome = await pickOrFallback(
    async () => { throw new Error('directory-picker/unavailable: browse backend'); },
    async (...args) => { fallbackArgs.push(args); },
  );
  assert.equal(outcome.status, 'fallback');
  assert.deepEqual(fallbackArgs, [[]], 'built-in browser must be opened once with no preset path');
});
