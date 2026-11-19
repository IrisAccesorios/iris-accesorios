const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const compile = text => ts.transpileModule(text, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
} }).outputText;

// A deterministic DOM model tests controller decisions; this is not a browser focus test.
class Element {
  constructor(document, tag = 'div', options = {}) {
    Object.assign(this, { ownerDocument: document, tag, children: [], parentElement: null,
      tabIndex: ['button', 'input', 'select', 'textarea', 'a'].includes(tag) ? 0 : -1,
      zIndex: 'auto', visibility: 'visible', role: null, modal: false }, options);
  }
  append(element) { element.parentElement = this; this.children.push(element); return element; }
  remove() { this.parentElement.children = this.parentElement.children.filter(child => child !== this); this.parentElement = null; }
  contains(element) { return element === this || this.children.some(child => child.contains(element)); }
  get isConnected() { return this === this.ownerDocument.body || this.ownerDocument.body.contains(this); }
  closest() { for (let node = this; node; node = node.parentElement) if (node.hidden || node.inert || node.ariaHidden) return node; return null; }
  getClientRects() { return this.hidden ? [] : [{}]; }
  matches(selector) { assert.equal(selector, ':disabled'); return Boolean(this.disabled); }
  querySelectorAll() { return this.children.flatMap(child => [child, ...child.querySelectorAll()]); }
  compareDocumentPosition(other) { return this.ownerDocument.all().indexOf(this) < this.ownerDocument.all().indexOf(other) ? 4 : 2; }
  focus() { this.ownerDocument.activeElement = this; this.ownerDocument.dispatch('focusin', { target: this }); }
}
function environment() {
  const listeners = new Map();
  const document = {
    defaultView: { getComputedStyle: element => ({ visibility: element.visibility, zIndex: element.zIndex }) },
    addEventListener(type, listener) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(listener); },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    all() { return [this.body, ...this.body.querySelectorAll()]; },
    querySelectorAll() { return this.all().filter(element => element.modal && ['dialog', 'alertdialog'].includes(element.role)); },
    dispatch(type, event) { for (const listener of [...(listeners.get(type) ?? [])]) { listener(event); if (event.stopped) break; } },
  };
  document.body = new Element(document); document.activeElement = document.body;
  const opener = document.body.append(new Element(document, 'button')); opener.focus();
  const make = (z = 50, parent = document.body) => {
    const overlay = parent.append(new Element(document, 'div', { zIndex: String(z) }));
    const dialog = overlay.append(new Element(document, 'div', { role: 'dialog', modal: true }));
    return { overlay, dialog, button: options => dialog.append(new Element(document, 'button', options)) };
  };
  const exports = {};
  vm.runInNewContext(compile(fs.readFileSync('src/components/ui/Modal/dialog-focus.ts', 'utf8')), {
    exports, HTMLElement: Element, Node: { DOCUMENT_POSITION_FOLLOWING: 4 },
  });
  const key = (value, shiftKey = false, defaultPrevented = false) => {
    const event = { key: value, shiftKey, defaultPrevented, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
    document.dispatch('keydown', event); return event;
  };
  return { document, opener, make, key, listeners, ...exports };
}

test('initial focus skips disabled, hidden, inert and negative-tabindex candidates', () => {
  const e = environment(), m = e.make();
  m.button({ disabled: true }); m.button({ hidden: true }); m.button({ visibility: 'hidden' });
  m.button({ inert: true }); m.button({ tabIndex: -1 }); const first = m.button();
  const cleanup = e.attachDialogFocus(m.dialog, () => {});
  assert.equal(e.document.activeElement, first); cleanup();
});

test('existing autofocus inside the dialog is preserved', () => {
  const e = environment(), m = e.make(); m.button(); const second = m.button(); second.focus();
  const cleanup = e.attachDialogFocus(m.dialog, () => {});
  assert.equal(e.document.activeElement, second); cleanup();
});

test('Tab and Shift+Tab wrap while an interior Tab remains native', () => {
  const e = environment(), m = e.make(); const first = m.button(), middle = m.button(), last = m.button();
  const cleanup = e.attachDialogFocus(m.dialog, () => {});
  last.focus(); assert.equal(e.key('Tab').defaultPrevented, true); assert.equal(e.document.activeElement, first);
  assert.equal(e.key('Tab', true).defaultPrevented, true); assert.equal(e.document.activeElement, last);
  middle.focus(); assert.equal(e.key('Tab').defaultPrevented, false); cleanup();
});

test('one focusable element retains forward and reverse Tab', () => {
  const e = environment(), m = e.make(); const only = m.button();
  const cleanup = e.attachDialogFocus(m.dialog, () => {});
  for (const reverse of [false, true]) { assert.equal(e.key('Tab', reverse).defaultPrevented, true); assert.equal(e.document.activeElement, only); }
  cleanup();
});

test('no focusable elements focuses the container and contains both Tab directions', () => {
  const e = environment(), m = e.make(); m.button({ disabled: true });
  const cleanup = e.attachDialogFocus(m.dialog, () => {});
  assert.equal(e.document.activeElement, m.dialog);
  for (const reverse of [false, true]) { assert.equal(e.key('Tab', reverse).defaultPrevented, true); assert.equal(e.document.activeElement, m.dialog); }
  cleanup();
});

test('links, inputs, selects, textareas and tabindex elements participate in positive tab order', () => {
  const e = environment(), m = e.make();
  for (const tag of ['a', 'input', 'select', 'textarea', 'div']) m.dialog.append(new Element(e.document, tag, { tabIndex: 0 }));
  const priority = m.button({ tabIndex: 1 });
  const cleanup = e.attachDialogFocus(m.dialog, () => {});
  assert.equal(e.document.activeElement, priority); cleanup();
});

test('programmatic background focus is redirected inside the active dialog', () => {
  const e = environment(), m = e.make(); const first = m.button();
  const cleanup = e.attachDialogFocus(m.dialog, () => {});
  e.opener.focus(); assert.equal(e.document.activeElement, first); cleanup();
});

test('Escape invokes the callback once and respects an already-handled event', () => {
  const e = environment(), m = e.make(); m.button(); let calls = 0;
  const cleanup = e.attachDialogFocus(m.dialog, () => { calls++; });
  e.key('Escape', false, true); assert.equal(calls, 0);
  assert.equal(e.key('Escape').defaultPrevented, true); assert.equal(calls, 1);
  cleanup();
});

test('cleanup removes listeners and safely restores the connected opener', () => {
  const e = environment(), m = e.make(); m.button();
  const cleanup = e.attachDialogFocus(m.dialog, () => {}); m.overlay.remove(); cleanup();
  assert.equal(e.document.activeElement, e.opener);
  assert.equal(e.listeners.get('keydown').size, 0); assert.equal(e.listeners.get('focusin').size, 0);
});

test('detached or disabled openers are never restored', () => {
  for (const mode of ['detached', 'disabled']) {
    const e = environment(), m = e.make(); const first = m.button();
    const cleanup = e.attachDialogFocus(m.dialog, () => {});
    if (mode === 'detached') e.opener.remove(); else e.opener.disabled = true;
    m.overlay.remove(); cleanup(); assert.equal(e.document.activeElement, first);
  }
});

test('repeated open-close cycles leave no listeners behind', () => {
  const e = environment();
  for (let index = 0; index < 20; index++) {
    const m = e.make(); m.button(); const cleanup = e.attachDialogFocus(m.dialog, () => {});
    m.overlay.remove(); cleanup();
    assert.equal(e.document.activeElement, e.opener); assert.equal(e.listeners.get('keydown').size, 0);
  }
});

test('stacked dialogs close only the upper level even if it is removed synchronously', () => {
  const e = environment(), lower = e.make(); const trigger = lower.button(); let lowerCalls = 0, upperCalls = 0;
  const lowerCleanup = e.attachDialogFocus(lower.dialog, () => { lowerCalls++; });
  const upper = e.make(); upper.button(); let upperCleanup;
  upperCleanup = e.attachDialogFocus(upper.dialog, () => { upperCalls++; upper.overlay.remove(); upperCleanup(); });
  e.key('Escape'); assert.equal(upperCalls, 1); assert.equal(lowerCalls, 0);
  assert.equal(e.document.activeElement, trigger);
  lower.overlay.remove(); lowerCleanup();
});

test('a higher foreign dialog prevents lower Escape and focus traps from competing', () => {
  const e = environment(), lower = e.make(); lower.button(); let calls = 0;
  const cleanup = e.attachDialogFocus(lower.dialog, () => { calls++; });
  const foreign = e.make(100); const target = foreign.button(); target.focus();
  e.key('Escape'); assert.equal(calls, 0); assert.equal(e.document.activeElement, target);
  cleanup(); assert.equal(e.document.activeElement, target);
});

test('stacking contexts respect higher layers and nested alerts', () => {
  const e = environment(), lower = e.make(50), upper = e.make(100);
  const nested = e.make(10, upper.dialog); nested.dialog.role = 'alertdialog';
  assert.equal(e.isTopDialog(lower.dialog), false); assert.equal(e.isTopDialog(nested.dialog), true);
  const later = e.make(100); assert.equal(e.isTopDialog(later.dialog), true);
});

let id = 0;
function renderShared(file, props, top = true) {
  const exports = {}, refs = [];
  vm.runInNewContext(compile(fs.readFileSync(file, 'utf8')), { exports, require: name => {
    if (name === 'react') return { useId: () => 'test-dialog-' + ++id, useRef: () => { const ref = { current: null }; refs.push(ref); return ref; } };
    if (name === 'react/jsx-runtime') return require('react/jsx-runtime');
    if (name.includes('dialog-focus')) return { isTopDialog: () => top };
    if (name.includes('useDialogFocus')) return { useDialogFocus() {} };
    if (name === 'lucide-react') return { X: () => null };
    if (name === 'next/image') return () => null;
    throw new Error('Unexpected dependency ' + name);
  } });
  const component = exports.Modal ?? exports.SuccessModal;
  return component(props);
}
function descendants(element) {
  if (!element || typeof element !== 'object') return [];
  return [element, ...[element.props?.children].flat(Infinity).flatMap(descendants)];
}
for (const [name, file] of [
  ['Modal', 'src/components/ui/Modal/Modal.tsx'], ['SuccessModal', 'src/components/ui/SuccessModal/Successmodal.tsx'],
]) {
  test(name + ' preserves role, unique accessible title, backdrop policy and interior click isolation', () => {
    let closes = 0;
    const props = { isOpen: true, title: 'Accessible title', onClose: () => { closes++; } };
    const first = renderShared(file, props), second = renderShared(file, props);
    const dialog = descendants(first).find(node => node.props?.role === 'dialog');
    assert.equal(dialog.props['aria-modal'], 'true'); assert.equal(dialog.props.tabIndex, -1);
    const heading = descendants(first).find(node => node.type === 'h2');
    assert.equal(dialog.props['aria-labelledby'], heading.props.id); assert.equal(heading.props.children, props.title);
    assert.notEqual(dialog.props['aria-labelledby'], descendants(second).find(node => node.type === 'h2').props.id);
    const overlay = {};
    first.props.onClick({ target: overlay, currentTarget: overlay }); assert.equal(closes, 1);
    first.props.onClick({ target: {}, currentTarget: overlay }); assert.equal(closes, 1);
    let stopped = false; dialog.props.onClick({ stopPropagation() { stopped = true; } }); assert.equal(stopped, true);
    renderShared(file, props, false).props.onClick({ target: overlay, currentTarget: overlay }); assert.equal(closes, 1);
    assert.equal(renderShared(file, { ...props, isOpen: false }), null);
  });
}

test('SuccessModal preserves primary callback before onClose', () => {
  const calls = [];
  const tree = renderShared('src/components/ui/SuccessModal/Successmodal.tsx', {
    isOpen: true, title: 'Done', onPrimaryAction: () => calls.push('primary'), onClose: () => calls.push('close'),
  });
  descendants(tree).find(node => node.type === 'button').props.onClick();
  assert.deepEqual(calls, ['primary', 'close']);
});


test('hook keeps the latest close callback without refocusing on rerender and cleans up each opening', () => {
  const slots = [], effects = new Map(); let cursor = 0, pending = [], attaches = 0, cleanups = 0, escape;
  const react = {
    useRef(value) { const index = cursor++; return slots[index] ??= { current: value }; },
    useEffect(setup, deps) {
      const index = cursor++, old = effects.get(index);
      if (!old || deps.some((value, offset) => !Object.is(value, old.deps[offset]))) pending.push({ index, setup, deps });
    },
  };
  const exports = {};
  vm.runInNewContext(compile(fs.readFileSync('src/components/ui/Modal/useDialogFocus.ts', 'utf8')), { exports, require: name => {
    if (name === 'react') return react;
    assert.equal(name, './dialog-focus');
    return { attachDialogFocus(dialog, onEscape) { attaches++; escape = onEscape; return () => { cleanups++; }; } };
  } });
  const ref = { current: {} }, calls = [];
  const render = (open, close) => {
    cursor = 0; pending = []; exports.useDialogFocus(ref, open, close);
    for (const effect of pending) { effects.get(effect.index)?.cleanup?.(); effects.set(effect.index, { ...effect, cleanup: effect.setup() }); }
  };
  render(false, () => {}); assert.equal(attaches, 0);
  render(true, () => calls.push('old')); assert.equal(attaches, 1);
  render(true, () => calls.push('new')); assert.equal(attaches, 1); escape(); assert.deepEqual(calls, ['new']);
  render(false, () => {}); assert.equal(cleanups, 1);
  render(true, () => {}); assert.equal(attaches, 2);
  for (const effect of effects.values()) effect.cleanup?.();
  assert.equal(cleanups, 2);
});

test('a consumer close veto remains in control of loading policy', () => {
  const e = environment(), m = e.make(); m.button(); let loading = true, closed = 0;
  const cleanup = e.attachDialogFocus(m.dialog, () => { if (!loading) closed++; });
  e.key('Escape'); assert.equal(closed, 0); assert.equal(e.isTopDialog(m.dialog), true);
  loading = false; e.key('Escape'); assert.equal(closed, 1); cleanup();
});
