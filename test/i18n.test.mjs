import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/**
 * Load the browser bundle the way the DSH module loader does, without a DOM.
 * Only the module-level code runs here; components are never rendered.
 */
function loadClient() {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  let exports;
  const react = {
    Component: class Component {},
    Fragment: Symbol('Fragment'),
    createElement: () => null,
    createContext: () => ({ Provider: () => null, Consumer: () => null }),
    useCallback: (fn) => fn,
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useReducer: (fn, initial) => [initial, () => {}],
    useRef: (value) => ({ current: value }),
    useState: (initial) => [initial, () => {}],
    useSyncExternalStore: () => 0,
  };
  const context = {
    console,
    BroadcastChannel: class { postMessage() {} close() {} },
    EventTarget: class { addEventListener() {} removeEventListener() {} dispatchEvent() {} },
    Event: class { constructor(type) { this.type = type; } },
    URL,
    JSON,
    Math,
    Date,
    Number,
    String,
    Object,
    Array,
    Set,
    Map,
    RegExp,
    Error,
    Symbol,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    window: {
      __ModuleLoader__: {
        load({ factory }) {
          exports = factory((id) => (id === 'react' ? react : id === 'react-dom' ? { createPortal: () => null } : {}));
        },
      },
    },
  };
  vm.runInNewContext(source, context, { filename: 'client.js' });
  return exports;
}

function fakeContext() {
  const registered = [];
  const effects = [];
  return {
    registered,
    ctx: {
      get: () => undefined,
      effect(fn, label) { effects.push(label); const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {}; },
      locale: {
        bind: () => (key, params) => {
          const template = registered.at(-1)?.dict.zh?.[key] ?? key;
          if (params === undefined) return template;
          return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
        },
        register(ns, dict) { registered.push({ ns, dict }); return () => {}; },
        getSnapshot: () => ({ active: 'en', revision: 0 }),
        subscribe: () => () => {},
      },
      slots: {
        inject: (name, callback) => callback(),
        register: (options) => ({ options }),
        entries: () => [],
      },
    },
  };
}

test('client registers English and Chinese dictionaries with the locale service', () => {
  const client = loadClient();
  assert.equal(client.inject.join(','), 'slots,locale');
  const { ctx, registered } = fakeContext();
  client.apply(ctx);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].ns, 'dsh-session');
  const { en, zh } = registered[0].dict;
  assert.ok(Object.keys(en).length > 200);
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const [key, value] of Object.entries(zh)) assert.equal(value, key, `zh must keep the source copy for ${key}`);
});

test('English catalog covers every Chinese UI key with matching placeholders', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  const { ctx, registered } = fakeContext();
  loadClient().apply(ctx);
  const { en } = registered[0].dict;
  const keys = [...source.matchAll(/\btr\('((?:[^'\\]|\\.)*)'/g)].map((match) => match[1].replace(/\\'/g, "'"));
  const missing = [...new Set(keys)].filter((key) => !(key in en));
  assert.deepEqual(missing, []);
  for (const [key, translated] of Object.entries(en)) {
    const fromKey = [...key.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    const fromValue = [...translated.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    assert.deepEqual(fromValue, fromKey, `placeholder mismatch for ${key}`);
  }
});

test('apply keeps working when the locale service is unavailable', () => {
  const client = loadClient();
  const { ctx } = fakeContext();
  delete ctx.locale;
  assert.doesNotThrow(() => client.apply(ctx));
});

test('English and Chinese copies differ only where translation is expected', () => {
  const { ctx, registered } = fakeContext();
  loadClient().apply(ctx);
  const { en, zh } = registered[0].dict;
  // Placeholder-only keys ("{n} · {label}") share their shape across locales;
  // every key carrying Chinese copy must have distinct English wording.
  const identical = Object.keys(en).filter((key) => en[key] === zh[key] && /[\u4e00-\u9fff]/.test(key));
  assert.deepEqual(identical, []);
});
