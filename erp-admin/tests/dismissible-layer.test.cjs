const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const compile = source => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
} }).outputText;

class TestNode {
  constructor(children = []) { this.children = children; }
  contains(target) { return target === this || this.children.some(child => child.contains(target)); }
}
function harness() {
  const listeners = new Map(), slots = [], effects = new Map();
  let cursor = 0, pending = [], added = 0, removed = 0;
  const react = {
    useRef(value) { const index = cursor++; return slots[index] ??= { current: value }; },
    useLayoutEffect(setup, deps) { schedule('layout', setup, deps); },
    useEffect(setup, deps) { schedule('passive', setup, deps); },
  };
  function schedule(kind, setup, deps) {
    const index = cursor++, old = effects.get(index);
    if (!old || deps.some((value, offset) => !Object.is(value, old.deps[offset]))) pending.push({ index, kind, setup, deps });
  }
  const document = {
    addEventListener(type, listener, options) {
      assert.equal(options, undefined, 'event phase must remain bubbling');
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener); added++;
    },
    removeEventListener(type, listener, options) {
      assert.equal(options, undefined); assert.ok(listeners.get(type)?.delete(listener)); removed++;
    },
  };
  const exports = {};
  vm.runInNewContext(compile(fs.readFileSync('src/hooks/useDismissibleLayer.ts', 'utf8')), {
    exports, document, Node: TestNode, require: name => { assert.equal(name, 'react'); return react; },
  });
  const render = options => { cursor = 0; pending = []; exports.useDismissibleLayer(options); };
  const commit = () => {
    for (const kind of ['layout', 'passive']) for (const effect of pending.filter(item => item.kind === kind)) {
      effects.get(effect.index)?.cleanup?.();
      effects.set(effect.index, { ...effect, cleanup: effect.setup() });
    }
    pending = [];
  };
  const update = options => { render(options); commit(); };
  const unmount = () => { for (const effect of effects.values()) { effect.cleanup?.(); effect.cleanup = undefined; } };
  const replay = () => { unmount(); for (const effect of effects.values()) effect.cleanup = effect.setup(); };
  const dispatch = (type, props = {}) => {
    const event = { target: new TestNode(), key: '', defaultPrevented: false, propagationStopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.propagationStopped = true; }, ...props };
    for (const listener of [...(listeners.get(type) ?? [])]) listener(event);
    return event;
  };
  return { update, render, commit, unmount, replay, dispatch, listeners,
    get added() { return added; }, get removed() { return removed; } };
}
const options = (refs, onDismiss, extra = {}) => ({ enabled: true, refs, onDismiss, ...extra });

test('interior nodes and descendants do not dismiss; outside pointerdown dismisses once', () => {
  const h = harness(), child = new TestNode(), container = new TestNode([child]); let calls = 0;
  h.update(options([{ current: container }], () => { calls++; }));
  h.dispatch('pointerdown', { target: container }); h.dispatch('pointerdown', { target: child }); assert.equal(calls, 0);
  h.dispatch('pointerdown'); assert.equal(calls, 1); h.unmount();
});

test('multiple refs include separate trigger and portal-style content roots', () => {
  const h = harness(), trigger = new TestNode(), content = new TestNode(); let calls = 0;
  h.update(options([{ current: trigger }, { current: content }], () => { calls++; }));
  h.dispatch('pointerdown', { target: trigger }); h.dispatch('pointerdown', { target: content }); assert.equal(calls, 0);
  h.dispatch('pointerdown'); assert.equal(calls, 1); h.unmount();
});

test('Escape is optional and other keys do not dismiss', () => {
  const h = harness(); let calls = 0;
  h.update(options([], () => { calls++; })); h.dispatch('keydown', { key: 'Enter' }); assert.equal(calls, 0);
  h.dispatch('keydown', { key: 'Escape' }); assert.equal(calls, 1);
  h.update(options([], () => { calls++; }, { escapeKey: false }));
  h.dispatch('keydown', { key: 'Escape' }); assert.equal(calls, 1); assert.equal(h.listeners.get('keydown').size, 0);
  h.dispatch('pointerdown'); assert.equal(calls, 2); h.unmount();
});

test('closed or disabled layers register no active behavior', () => {
  const h = harness(); let calls = 0;
  h.update(options([], () => { calls++; }, { enabled: false }));
  assert.equal(h.added, 0); h.dispatch('pointerdown'); h.dispatch('keydown', { key: 'Escape' }); assert.equal(calls, 0);
  h.update(options([], () => { calls++; })); h.update(options([], () => { calls++; }, { enabled: false }));
  assert.equal(h.added, h.removed); h.dispatch('pointerdown'); assert.equal(calls, 0); h.unmount();
});

test('cleanup removes every registered listener', () => {
  const h = harness(); h.update(options([], () => {})); assert.equal(h.added, 2);
  h.unmount(); assert.equal(h.removed, 2);
  assert.equal(h.listeners.get('pointerdown').size, 0); assert.equal(h.listeners.get('keydown').size, 0);
});

test('committed callback updates do not reinstall listeners', () => {
  const h = harness(), calls = [];
  h.update(options([], () => calls.push('first')));
  h.render(options([], () => calls.push('second')));
  h.dispatch('pointerdown'); assert.deepEqual(calls, ['first']);
  h.commit(); h.dispatch('pointerdown'); h.dispatch('keydown', { key: 'Escape' });
  assert.deepEqual(calls, ['first', 'second', 'second']); assert.equal(h.added, 2); h.unmount();
});

test('changing refs and ref.current uses the current interior without reinstalling', () => {
  const h = harness(), a = new TestNode(), b = new TestNode(); let calls = 0;
  const ref = { current: a }; h.update(options([ref], () => { calls++; }));
  ref.current = b; h.dispatch('pointerdown', { target: b }); assert.equal(calls, 0);
  h.update(options([{ current: a }], () => { calls++; })); h.dispatch('pointerdown', { target: a }); assert.equal(calls, 0);
  h.dispatch('pointerdown', { target: b }); assert.equal(calls, 1); assert.equal(h.added, 2); h.unmount();
});

test('setup-cleanup-setup replay does not duplicate listeners', () => {
  const h = harness(); let calls = 0; h.update(options([], () => { calls++; })); h.replay();
  assert.equal(h.listeners.get('pointerdown').size, 1); assert.equal(h.listeners.get('keydown').size, 1);
  h.dispatch('pointerdown'); assert.equal(calls, 1); h.unmount(); assert.equal(h.added, h.removed);
});

test('nested refs ignore descendants and the hook preserves pointerdown timing', () => {
  const h = harness(), grandchild = new TestNode(), child = new TestNode([grandchild]), parent = new TestNode([child]); let calls = 0;
  h.update(options([{ current: parent }], () => { calls++; })); h.dispatch('pointerdown', { target: grandchild });
  h.dispatch('mousedown'); h.dispatch('click'); assert.equal(calls, 0);
  h.dispatch('pointerdown'); assert.equal(calls, 1); h.unmount();
});

test('non-Node targets are ignored and missing refs preserve previous outside behavior', () => {
  const h = harness(); let calls = 0; h.update(options([{ current: null }], () => { calls++; }));
  for (const target of [null, {}, 'text']) h.dispatch('pointerdown', { target }); assert.equal(calls, 0);
  h.dispatch('pointerdown'); assert.equal(calls, 1); h.unmount();
});

test('dismissal does not change preventDefault or propagation policy', () => {
  const h = harness(); let calls = 0; h.update(options([], () => { calls++; }));
  for (const event of [h.dispatch('pointerdown'), h.dispatch('keydown', { key: 'Escape' })]) {
    assert.equal(event.defaultPrevented, false); assert.equal(event.propagationStopped, false);
  }
  // Existing consumers also close when an earlier listener already prevented the key.
  h.dispatch('keydown', { key: 'Escape', defaultPrevented: true }); assert.equal(calls, 3); h.unmount();
});

for (const [file, setter, closedValue] of [
  ['src/features/productos/components/ProductFilter.tsx', 'setIsOpen', false],
  ['src/features/clientes/components/LastOrderDateFilter.tsx', 'setIsOpen', false],
  ['src/components/layout/topbar/ProfileDropdown.tsx', 'setOpenedAtPathname', null],
]) {
  test('actual consumer wiring preserves its close action: ' + file, () => {
    const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true), calls = [];
    const expressions = [];
    function visit(node) {
      if (ts.isCallExpression(node) && node.expression.getText(sf) === 'useDismissibleLayer') expressions.push(node.arguments[0].getText(sf));
      ts.forEachChild(node, visit);
    }
    visit(sf); assert.equal(expressions.length, 1);
    const root = new TestNode(), containerRef = { current: root }, h = harness();
    const configuration = vm.runInNewContext('(' + expressions[0] + ')', {
      isOpen: true, containerRef, [setter]: value => calls.push(value),
    });
    h.update(configuration); h.dispatch('pointerdown', { target: root }); assert.equal(calls.length, 0);
    h.dispatch('pointerdown'); h.dispatch('keydown', { key: 'Escape' });
    assert.deepEqual(calls, [closedValue, closedValue]); h.unmount();
  });
}
