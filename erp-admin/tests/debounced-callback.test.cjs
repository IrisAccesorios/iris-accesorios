const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

function clock() {
  let now = 0;
  let next = 0;
  const tasks = new Map();
  return {
    setTimeout(callback, delay) {
      const id = ++next;
      tasks.set(id, { callback, due: now + delay });
      return id;
    },
    clearTimeout(id) { tasks.delete(id); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const entry = [...tasks].sort((a, b) => a[1].due - b[1].due || a[0] - b[0])
          .find(([, task]) => task.due <= end);
        if (!entry) break;
        const [id, task] = entry;
        tasks.delete(id);
        now = task.due;
        task.callback();
      }
      now = end;
    },
    get size() { return tasks.size; },
  };
}

// Isolated hook lifecycle: no browser, dependencies or real-time sleeps.
function harness() {
  const timer = clock();
  const slots = [];
  let cursor = 0;
  const effects = [];
  const cleanups = [];
  const react = {
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useCallback(callback) { const i = cursor++; return slots[i] ??= callback; },
    useEffect(effect) {
      const i = cursor++;
      if (!slots[i]) { slots[i] = true; effects.push(effect); }
    },
  };
  const exports = {};
  const source = fs.readFileSync(path.join(root, 'src/hooks/useDebouncedCallback.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(compiled, { exports, require(name) {
    assert.equal(name, 'react');
    return react;
  }, setTimeout: timer.setTimeout, clearTimeout: timer.clearTimeout });
  function render() {
    cursor = 0;
    const debounce = exports.useDebouncedCallback();
    for (const effect of effects.splice(0)) cleanups.push(effect());
    return debounce;
  }
  return { timer, render, unmount() { for (const cleanup of cleanups.splice(0)) cleanup(); } };
}

test('initial value stays visible until the entire delay elapses', () => {
  const h = harness();
  let value = 'initial';
  h.render()(() => { value = 'next'; }, 300);
  assert.equal(value, 'initial');
  h.timer.advance(299);
  assert.equal(value, 'initial');
  h.timer.advance(1);
  assert.equal(value, 'next');
  assert.equal(h.timer.size, 0);
});

test('rapid scheduling runs only the latest callback and stale cleanup is harmless', () => {
  const h = harness();
  const calls = [];
  const debounce = h.render();
  const oldCleanup = debounce(() => calls.push('old'), 300);
  h.timer.advance(100);
  debounce(() => calls.push('new'), 300);
  oldCleanup();
  h.timer.advance(299);
  assert.deepEqual(calls, []);
  h.timer.advance(1);
  assert.deepEqual(calls, ['new']);
});

test('effect cleanup and unmount cancel pending work idempotently', () => {
  const h = harness();
  let calls = 0;
  const debounce = h.render();
  const cancel = debounce(() => calls++, 500);
  cancel(); cancel();
  h.timer.advance(500);
  assert.equal(calls, 0);
  const cancelAgain = debounce(() => calls++, 500);
  h.unmount(); cancelAgain();
  h.timer.advance(500);
  assert.equal(calls, 0);
  assert.equal(h.timer.size, 0);
});

test('rescheduling with a changed delay starts a new deadline', () => {
  const h = harness();
  let calls = 0;
  const debounce = h.render();
  debounce(() => calls++, 500);
  h.timer.advance(100);
  debounce(() => calls++, 50);
  h.timer.advance(49);
  assert.equal(calls, 0);
  h.timer.advance(1);
  assert.equal(calls, 1);
  h.timer.advance(500);
  assert.equal(calls, 1);
});

test('empty and repeated values are neither normalized nor suppressed', () => {
  const h = harness();
  const values = [];
  const debounce = h.render();
  for (const value of ['', '', '  raw  ', '  raw  ']) {
    debounce(() => values.push(value), 1);
    h.timer.advance(1);
  }
  assert.deepEqual(values, ['', '', '  raw  ', '  raw  ']);
});

test('zero delay remains asynchronous', () => {
  const h = harness();
  let called = false;
  h.render()(() => { called = true; }, 0);
  assert.equal(called, false);
  h.timer.advance(0);
  assert.equal(called, true);
});

test('scheduler is stable across renders and retains the scheduled closure', () => {
  const h = harness();
  const debounce = h.render();
  const values = [];
  function schedule(value) { debounce(() => values.push(value), 300); }
  schedule('captured');
  assert.equal(h.render(), debounce);
  h.timer.advance(300);
  assert.deepEqual(values, ['captured']);
});

test('cleanup and setup replay leave exactly one callback', () => {
  const h = harness();
  const debounce = h.render();
  let calls = 0;
  const cancel = debounce(() => calls++, 300);
  h.unmount(); cancel();
  debounce(() => calls++, 300);
  h.timer.advance(300);
  assert.equal(calls, 1);
});

test('callback failures propagate and do not prevent subsequent schedules', () => {
  const h = harness();
  const debounce = h.render();
  debounce(() => { throw new Error('callback failure'); }, 1);
  assert.throws(() => h.timer.advance(1), /callback failure/);
  assert.equal(h.timer.size, 0);
  let called = false;
  debounce(() => { called = true; }, 1);
  h.timer.advance(1);
  assert.equal(called, true);
});

const consumers = [
  { file: 'src/features/equipo/hooks/useEquipoTable.ts', delay: 350,
    deps: ['searchInput', 'debounce'], expected: [['search', '  raw  ']] },
  { file: 'src/features/proveedores/components/ProveedorPage.tsx', delay: 500,
    deps: ['search', 'debounce'], expected: [['search', '  raw  '], ['page', 1]] },
  { file: 'src/features/compras/components/ComprasListView.tsx', delay: 300,
    deps: ['debouncedSearch', 'search', 'debounce'],
    expected: [['loading', true], ['search', '  raw  '], ['page', 1]] },
];

function effectFor(consumer) {
  const source = fs.readFileSync(path.join(root, consumer.file), 'utf8');
  const sf = ts.createSourceFile(consumer.file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(sf) === 'useEffect' &&
        node.arguments[0].getText(sf).includes('return debounce(')) effect = node;
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.ok(effect, consumer.file);
  assert.deepEqual(effect.arguments[1].elements.map(node => node.getText(sf)), consumer.deps);
  return effect.arguments[0].getText(sf);
}

function scheduleConsumer(h, consumer, search, debouncedSearch, trace) {
  const effect = vm.runInNewContext('(' + effectFor(consumer) + ')', {
    debounce: h.render(), searchInput: search, search, debouncedSearch,
    SEARCH_DEBOUNCE_MS: 350,
    setSearch: value => trace.push(['search', value]),
    setDebouncedSearch: value => trace.push(['search', value]),
    setCurrentPage: value => trace.push(['page', value]),
    setPage: value => trace.push(['page', value]),
    setLoading: value => trace.push(['loading', value]),
  });
  return effect();
}

for (const consumer of consumers) {
  test(`${consumer.file}: original delay, raw text, cancellation and setter order`, () => {
    const h = harness();
    const trace = [];
    const cancel = scheduleConsumer(h, consumer, 'old', '', trace);
    h.timer.advance(10);
    cancel();
    scheduleConsumer(h, consumer, '  raw  ', '', trace);
    h.timer.advance(consumer.delay - 1);
    assert.deepEqual(trace, []);
    h.timer.advance(1);
    assert.deepEqual(trace, consumer.expected);
    h.timer.advance(consumer.delay);
    assert.deepEqual(trace, consumer.expected);
  });
  test(`${consumer.file}: empty input and unmount preserve downstream rules`, () => {
    const h = harness();
    const trace = [];
    scheduleConsumer(h, consumer, '', '', trace);
    assert.deepEqual(trace, []);
    h.timer.advance(consumer.delay);
    const expected = consumer.delay === 300 ? [] : consumer.delay === 350
      ? [['search', '']] : [['search', ''], ['page', 1]];
    assert.deepEqual(trace, expected);
    scheduleConsumer(h, consumer, 'pending', '', trace);
    h.unmount();
    h.timer.advance(consumer.delay);
    assert.deepEqual(trace, expected);
  });
}

test('Compras retains the equality guard without changing loading or pagination', () => {
  const h = harness();
  const trace = [];
  scheduleConsumer(h, consumers[2], 'same', 'same', trace);
  h.timer.advance(300);
  assert.deepEqual(trace, []);
});
