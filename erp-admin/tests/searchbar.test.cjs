const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// Baseline DOM profiles captured before consolidation; class whitespace is normalized.
const BASELINE = {
  "shared": {
    "tag": "div",
    "attrs": {
      "className": "flex w-full max-w-xs items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 transition-colors focus-within:border-brand-primary focus-within:ring-2 focus-within:ring-indigo-100"
    },
    "children": [
      {
        "tag": "SearchIcon",
        "attrs": {
          "size": 16,
          "className": "shrink-0 text-gray-400"
        },
        "children": []
      },
      {
        "tag": "input",
        "attrs": {
          "type": "text",
          "value": "",
          "placeholder": "Buscar",
          "className": "w-full bg-transparent text-sm text-gray-700 placeholder:text-gray-400 focus:outline-none"
        },
        "children": []
      }
    ]
  },
  "compras": {
    "tag": "label",
    "attrs": {
      "className": "flex h-11 items-center gap-2 rounded-[5px] border border-[#878A92] bg-white px-[14px] text-shadow-brand-text-oscuro has-disabled:cursor-not-allowed has-disabled:opacity-50"
    },
    "children": [
      {
        "tag": "SearchIcon",
        "attrs": {
          "aria-hidden": "true",
          "className": "shrink-0",
          "size": 20,
          "strokeWidth": 2
        },
        "children": []
      },
      {
        "tag": "input",
        "attrs": {
          "type": "search",
          "value": "",
          "placeholder": "Buscar compras",
          "aria-label": "Buscar compras",
          "className": "min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#878A92] disabled:cursor-not-allowed"
        },
        "children": []
      }
    ]
  }
};

function load(file, shared) {
  const exports = {};
  const jsx = (type, props) => typeof type === 'function' ? type(props) : { type, props };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, { exports, require: name => {
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name === 'lucide-react') return { Search: 'SearchIcon' };
    if (name === '@/components/ui/SearchBar') return { SearchBar: shared };
    throw new Error('Unexpected dependency ' + name);
  } });
  return exports.SearchBar;
}
const Shared = load('src/components/ui/SearchBar/SearchBar.tsx');
const Compras = load('src/features/compras/components/SearchBar.tsx', Shared);
function profile(node) {
  const attrs = {};
  for (const [key, value] of Object.entries(node.props)) {
    if (key === 'children' || typeof value === 'function' || value === undefined || value === false) continue;
    attrs[key] = key === 'className' ? value.replace(/\s+/g, ' ').trim() : key.startsWith('aria-') ? String(value) : value;
  }
  return { tag: node.type, attrs, children: [node.props.children].flat().filter(child => child != null).map(profile) };
}
const input = tree => tree.props.children.find(child => child.type === 'input');
const noop = () => {};

test('existing shared defaults preserve the baseline presentation and DOM contract', () => {
  assert.deepEqual(profile(Shared({ value: '', onChange: noop })), BASELINE.shared);
});

test('Compras wrapper preserves its complete baseline DOM profile', () => {
  assert.deepEqual(profile(Compras({ value: '', placeholder: 'Buscar compras', onChange: noop })), BASELINE.compras);
});

for (const [consumer, placeholder, className] of [
  ['Equipo', 'Buscar', ''], ['Proveedores', 'Buscar', ''],
  ['Clientes', 'Buscar...', 'w-full sm:w-[260px]'], ['Productos', 'Buscar productos', ''],
]) {
  test('shared consumer configuration remains compatible: ' + consumer, () => {
    const expected = structuredClone(BASELINE.shared);
    expected.children[1].attrs.value = 'consulta'; expected.children[1].attrs.placeholder = placeholder;
    if (className) expected.attrs.className += ' ' + className;
    assert.deepEqual(profile(Shared({ value: 'consulta', placeholder, className, onChange: noop })), expected);
  });
}

test('controlled values and raw changes propagate exactly once without normalization', () => {
  for (const Component of [Shared, Compras]) {
    const calls = [];
    const tree = Component({ value: 'original', placeholder: 'Buscar', onChange: value => calls.push(value) });
    assert.equal(input(tree).props.value, 'original');
    for (const value of ['', '  texto  ', 'Niño 👟', '<tag>', '0']) input(tree).props.onChange({ target: { value } });
    assert.deepEqual(calls, ['', '  texto  ', 'Niño 👟', '<tag>', '0']);
    assert.equal(input(tree).props.value, 'original');
  }
});

test('clear remains a native empty-value change without a new clear button', () => {
  for (const Component of [Shared, Compras]) {
    let count = 0;
    const tree = Component({ value: 'texto', placeholder: 'Buscar', onChange: value => { count++; assert.equal(value, ''); } });
    input(tree).props.onChange({ target: { value: '' } });
    assert.equal(count, 1); assert.equal(tree.props.children.some(child => child.type === 'button'), false);
  }
});

test('disabled is forwarded to the native input without changing callbacks', () => {
  for (const Component of [Shared, Compras]) {
    const tree = Component({ value: 'texto', placeholder: 'Buscar', disabled: true, onChange: noop });
    assert.equal(input(tree).props.disabled, true);
    assert.equal(input(Component({ value: '', placeholder: 'Buscar', onChange: noop })).props.disabled, false);
  }
  assert.match(Compras({ value: '', placeholder: 'Buscar', onChange: noop }).props.className, /has-disabled:opacity-50/);
});

test('Compras keeps accessible label fallback and explicit overrides', () => {
  for (const ariaLabel of [undefined, 'Buscar producto', '']) {
    const tree = Compras({ value: '', placeholder: 'Buscar en el inventario', ariaLabel, onChange: noop });
    assert.equal(input(tree).props['aria-label'], ariaLabel ?? 'Buscar en el inventario');
    assert.equal(tree.type, 'label');
    assert.equal(String(tree.props.children[0].props['aria-hidden']), 'true');
  }
  assert.equal(input(Shared({ value: '', onChange: noop, ariaLabel: 'Búsqueda' })).props['aria-label'], 'Búsqueda');
});

test('native text/search semantics remain explicit and backwards compatible', () => {
  assert.equal(input(Shared({ value: '', onChange: noop })).props.type, 'text');
  assert.equal(input(Compras({ value: '', placeholder: 'Buscar', onChange: noop })).props.type, 'search');
  assert.equal(input(Shared({ value: '', type: 'search', onChange: noop })).props.type, 'search');
});

test('Compras preserves width, size overrides and optional classes', () => {
  for (const className of ['!h-10 w-full sm:w-[280px]', 'w-full sm:w-[320px]', 'w-full sm:w-[300px]']) {
    const result = profile(Compras({ value: '', placeholder: 'Buscar compras', className, onChange: noop }));
    const expected = structuredClone(BASELINE.compras); expected.attrs.className += ' ' + className;
    assert.deepEqual(result, expected);
  }
});

test('no new autofocus, keyboard interception or focus-reset handlers are introduced', () => {
  for (const Component of [Shared, Compras]) {
    const tree = Component({ value: '', placeholder: 'Buscar', onChange: noop });
    for (const props of [tree.props, input(tree).props]) {
      for (const key of ['autoFocus', 'onKeyDown', 'onKeyUp', 'onFocus', 'onBlur', 'tabIndex']) assert.equal(props[key], undefined);
    }
  }
});
