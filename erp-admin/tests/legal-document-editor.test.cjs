const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { webcrypto } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const editorFile = 'src/features/contenido/components/LegalDocumentEditor.tsx';
const sample = () => ({ title: 'Documento', sections: [
  { id: 's1', title: 'Primera', blocks: [
    { id: 'p1', content: { type: 'paragraph', text: 'Párrafo inicial' } },
    { id: 'l1', content: { type: 'bulletList', items: ['Uno', 'Dos'] } },
  ] },
  { id: 's2', title: 'Segunda', blocks: [
    { id: 'n1', content: { type: 'numberedList', items: ['Primero'] } },
  ] },
] });
const plain = value => JSON.parse(JSON.stringify(value));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
async function settle() { for (let i = 0; i < 40; i++) await Promise.resolve(); }

// Actual component/model/publication functions, isolated React slots and JSX
// records. DOM layout, native inert and browser focus remain separate checks.
function harness(options = {}) {
  const slots = [], effects = [], cache = new Map(), apiCache = new Map();
  let cursor = 0, rootRender = false;
  const h = {
    props: { documentName: 'Términos', enablePreview: true, connectTerms: true, ...options },
    server: sample(), saveImpl: null, publishImpl: null, loadImpl: null, documentUpdates: 0,
    calls: { load: [], save: [], publish: [], order: [], push: [], dirty: [], frames: [] },
    observers: [], layouts: [], fieldRef: null, captureLayouts: false,
  };
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!slots[i]) slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, value => {
        if (i === 0) h.documentUpdates++;
        slots[i].value = typeof value === 'function' ? value(slots[i].value) : value;
      }];
    },
    useRef(initial) {
      if (!rootRender) return h.fieldRef ?? { current: initial };
      const i = cursor++; return slots[i] ??= { current: initial };
    },
    useEffect(effect, deps) {
      const i = cursor++, previous = slots[i];
      if (!previous || deps.some((value, index) => value !== previous.deps[index])) {
        effects.push(() => { previous?.cleanup?.(); slots[i] = { deps, cleanup: effect() }; });
      }
    },
    useLayoutEffect(effect, deps) { if (h.captureLayouts) h.layouts.push({ effect, deps }); },
  };
  const jsx = (type, props, key) => ({ type, props, key });
  function api(kind) {
    if (apiCache.has(kind)) return apiCache.get(kind);
    const original = load(`src/features/contenido/services/${kind}-api.ts`);
    const name = kind === 'terms' ? 'Terms' : 'Privacy';
    const result = { ...original,
      [`load${name}Draft`]: async (_fetch, signal) => {
        h.calls.load.push({ kind, signal }); h.calls.order.push('load:' + kind);
        return h.loadImpl ? h.loadImpl(kind, signal) : { draft: structuredClone(h.server), publishedAt: null };
      },
      [`save${name}Draft`]: async payload => {
        h.calls.save.push({ kind, payload }); h.calls.order.push('save:' + kind);
        if (h.saveImpl) return h.saveImpl(payload);
        h.server = structuredClone(h.state.document);
        return { draft: structuredClone(h.server), publishedAt: null };
      },
      [`publish${name}Draft`]: async () => {
        h.calls.publish.push(kind); h.calls.order.push('publish:' + kind);
        return h.publishImpl ? h.publishImpl() : 'Publicación confirmada';
      },
    };
    apiCache.set(kind, result);
    return result;
  }
  function load(relative) {
    if (cache.has(relative)) return cache.get(relative);
    const exports = {}; cache.set(relative, exports);
    let source = fs.readFileSync(path.join(root, relative), 'utf8');
    if (relative === editorFile) {
      const marker = '  if (loading || loadError) {';
      assert.ok(source.includes(marker));
      source = source.replace(marker, `
        __capture({ updateDocument, updateSection, changeBlock, addSection, addBlock, cancelChanges,
          confirmExitWithoutSaving, handlePublish, handlePreview, returnToEditor },
          { document, loadedDraft, loadedTerms, selectedSectionId, selectedSection, hasChanges, errors,
            busy, busyRef, feedback, feedbackError, showPreview, showExitConfirmation, canPublish, loading, loadError });
${marker}`);
      source += '\nexports.__fields = { DocumentTextField };';
    }
    const compiled = ts.transpileModule(source, { fileName: relative, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
    } }).outputText;
    vm.runInNewContext(compiled, {
      exports, Error, AbortController, crypto: webcrypto,
      fetch() { throw new Error('Unexpected network request'); },
      __capture(actions, state) { h.actions = actions; h.state = state; },
      requestAnimationFrame(callback) { h.calls.frames.push(callback); },
      window: { document: { getElementById: () => null } },
      ResizeObserver: class {
        constructor(callback) { this.callback = callback; h.observers.push(this); }
        observe(field) { this.field = field; }
        disconnect() { this.disconnected = true; }
      },
      require(specifier) {
        if (specifier === 'react') return react;
        if (specifier === 'react/jsx-runtime') return { jsx, jsxs: jsx };
        if (specifier === 'next/navigation') return { useRouter: () => ({ push: url => h.calls.push.push(url) }) };
        if (specifier === 'lucide-react') return new Proxy({}, { get: (_, key) => `Icon:${String(key)}` });
        if (specifier.endsWith('/hooks/useUnsavedChangesWarning')) return { useUnsavedChangesWarning: dirty => h.calls.dirty.push(dirty) };
        if (/\/terms-api(?:\.ts)?$/.test(specifier)) return api('terms');
        if (/\/privacy-api(?:\.ts)?$/.test(specifier)) return api('privacy');
        if (specifier.startsWith('.')) {
          let target = path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier));
          if (!/\.tsx?$/.test(target)) target += fs.existsSync(path.join(root, target + '.tsx')) ? '.tsx' : '.ts';
          return load(target);
        }
        throw new Error('Unexpected dependency ' + specifier);
      },
    }, { filename: relative });
    return exports;
  }
  const editor = load(editorFile);
  h.render = () => {
    cursor = 0; rootRender = true;
    try { h.tree = editor.default(h.props); } finally { rootRender = false; }
    for (const effect of effects.splice(0)) effect();
    return h.tree;
  };
  h.ready = async () => { h.render(); await settle(); return h.render(); };
  h.expand = function expand(node) {
    if (node == null || typeof node !== 'object') return node;
    if (Array.isArray(node)) return Array.from(node, expand);
    if (typeof node.type === 'function' && node.type.name !== 'LegalDocumentPreview') return expand(node.type(node.props));
    return { ...node, props: { ...node.props, children: expand(node.props?.children) } };
  };
  h.field = props => editor.__fields.DocumentTextField(props);
  h.unmount = () => { for (const slot of slots) slot?.cleanup?.(); };
  return h;
}

function nodes(node) {
  if (node == null || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...nodes(node.props?.children)];
}
function text(node) {
  if (node == null || node === false) return '';
  if (Array.isArray(node)) return node.map(text).join('');
  return typeof node === 'object' ? text(node.props?.children) : String(node);
}
function labelled(h, label) {
  const node = nodes(h.expand(h.tree)).find(node => node.props['aria-label'] === label);
  assert.ok(node, label); return node;
}
function button(h, label) {
  const node = nodes(h.expand(h.tree)).find(node => node.type === 'button' && text(node).trim() === label);
  assert.ok(node, label); return node;
}
function paragraph(h, value = 'Editado') {
  labelled(h, 'Texto del bloque 1 de sección 1').props.onChange({ target: { value } }); h.render();
}

test('renders paragraph, bullet list and numbered list with their existing labels', async () => {
  const h = harness(); await h.ready();
  assert.equal(labelled(h, 'Texto del bloque 1 de sección 1').props.value, 'Párrafo inicial');
  assert.equal(labelled(h, 'Elemento 2 del bloque 2 de sección 1').props.value, 'Dos');
  assert.equal(labelled(h, 'Elemento 1 del bloque 1 de sección 2').props.value, 'Primero');
  assert.ok(text(h.expand(h.tree)).includes('•'));
  assert.ok(text(h.expand(h.tree)).includes('1.'));
});

test('paragraph edit updates only the matching block and invokes document update once', async () => {
  const h = harness(); await h.ready();
  const before = h.calls.dirty.length;
  const updates = h.documentUpdates;
  paragraph(h, '  Texto sin normalizar  ');
  assert.equal(h.state.document.sections[0].blocks[0].content.text, '  Texto sin normalizar  ');
  assert.equal(h.state.document.sections[1].blocks[0].content.items[0], 'Primero');
  assert.equal(h.state.document.sections[0].blocks[0].id, 'p1');
  assert.equal(h.state.hasChanges, true);
  assert.equal(h.calls.dirty.length, before + 1);
  assert.equal(h.documentUpdates, updates + 1);
});

test('changing block type preserves block identity and uses the existing empty-content factory', async () => {
  const h = harness(); await h.ready();
  labelled(h, 'Tipo del bloque 1 de sección 1').props.onChange({ target: { value: 'numberedList' } }); h.render();
  assert.deepEqual(plain(h.state.document.sections[0].blocks[0]), { id: 'p1', content: { type: 'numberedList', items: [''] } });
});

test('list editing, adding and removing an item preserve type and unaffected elements', async () => {
  const h = harness(); await h.ready();
  labelled(h, 'Elemento 2 del bloque 2 de sección 1').props.onChange({ target: { value: 'Segundo editado' } }); h.render();
  assert.deepEqual(plain(h.state.document.sections[0].blocks[1].content.items), ['Uno', 'Segundo editado']);
  labelled(h, 'Agregar elemento al bloque 2 de sección 1').props.onClick(); h.render();
  assert.deepEqual(plain(h.state.document.sections[0].blocks[1].content.items), ['Uno', 'Segundo editado', '']);
  labelled(h, 'Eliminar elemento 1 del bloque 2 de sección 1').props.onClick(); h.render();
  assert.deepEqual(plain(h.state.document.sections[0].blocks[1].content), { type: 'bulletList', items: ['Segundo editado', ''] });
});

test('block removal invokes its callback once and leaves the other section intact', async () => {
  const h = harness(); await h.ready();
  const updates = h.documentUpdates;
  labelled(h, 'Eliminar bloque 2 de sección 1').props.onClick(); h.render();
  assert.deepEqual(Array.from(h.state.document.sections[0].blocks, block => block.id), ['p1']);
  assert.equal(h.state.document.sections[1].blocks[0].id, 'n1');
  assert.equal(h.documentUpdates, updates + 1);
});

test('errors are associated with the correct block and clear after a valid edit', async () => {
  const h = harness(); await h.ready(); paragraph(h, ' ');
  const tree = h.expand(h.tree), error = nodes(tree).find(node => node.props.id === 'block-p1-error');
  assert.equal(error.props.role, 'alert');
  assert.equal(labelled(h, 'Texto del bloque 1 de sección 1').props['aria-describedby'], 'block-p1-error');
  assert.equal(labelled(h, 'Texto del bloque 1 de sección 1').props['aria-invalid'], true);
  assert.equal(labelled(h, 'Elemento 1 del bloque 2 de sección 1').props['aria-describedby'], undefined);
  paragraph(h, 'Corregido');
  assert.equal(labelled(h, 'Texto del bloque 1 de sección 1').props['aria-describedby'], undefined);
});

test('list errors only mark empty items and retain the shared block error ID', async () => {
  const h = harness(); await h.ready();
  labelled(h, 'Agregar elemento al bloque 2 de sección 1').props.onClick(); h.render();
  assert.equal(labelled(h, 'Elemento 1 del bloque 2 de sección 1').props['aria-invalid'], false);
  assert.equal(labelled(h, 'Elemento 3 del bloque 2 de sección 1').props['aria-invalid'], true);
  assert.equal(labelled(h, 'Elemento 3 del bloque 2 de sección 1').props['aria-describedby'], 'block-l1-error');
});

test('IDs stay unique/stable and section label-control relationships are unchanged', async () => {
  const h = harness(); await h.ready(); paragraph(h, '');
  const tree = h.expand(h.tree), all = nodes(tree), values = all.map(node => node.props.id).filter(Boolean);
  assert.equal(new Set(values).size, values.length);
  for (const label of all.filter(node => node.type === 'label' && node.props.htmlFor)) {
    assert.ok(all.some(node => node.props.id === label.props.htmlFor));
  }
  assert.ok(values.includes('block-p1-error'));
  paragraph(h, 'Otro'); paragraph(h, '');
  assert.equal(labelled(h, 'Texto del bloque 1 de sección 1').props['aria-describedby'], 'block-p1-error');
  for (const node of nodes(h.expand(h.tree)).filter(node => node.type === 'button')) assert.equal(node.props.type, 'button');
});

test('autosize retains layout timing, value dependency, height calculation and cleanup', () => {
  const h = harness(), heights = [], field = { style: {}, scrollHeight: 80, clientWidth: 300 };
  Object.defineProperty(field.style, 'height', { set: value => heights.push(value) });
  h.fieldRef = { current: field }; h.captureLayouts = true;
  const textarea = h.field({ value: 'Contenido', id: 'test-field', disabled: true, 'aria-describedby': 'error' });
  assert.equal(textarea.props.rows, 1);
  assert.equal(textarea.props.disabled, true);
  assert.equal(textarea.props['aria-describedby'], 'error');
  assert.deepEqual(heights, []);
  const layout = h.layouts[0]; assert.deepEqual(Array.from(layout.deps), ['Contenido']);
  const cleanup = layout.effect();
  assert.deepEqual(heights, ['auto', '80px']);
  h.observers[0].callback(); assert.equal(heights.length, 2);
  field.clientWidth = 320; field.scrollHeight = 100; h.observers[0].callback();
  assert.deepEqual(heights.slice(-2), ['auto', '100px']);
  cleanup(); assert.equal(h.observers[0].disconnected, true);
});

test('autosize tolerates a missing field and reruns with the updated value', () => {
  const h = harness(); h.captureLayouts = true;
  h.field({ value: 'Primero' }); assert.equal(h.layouts[0].effect(), undefined);
  h.field({ value: 'Segundo' }); assert.deepEqual(Array.from(h.layouts[1].deps), ['Segundo']);
});

test('section selection and adding a block keep ownership in the orchestrator', async () => {
  const h = harness(); await h.ready();
  labelled(h, 'Sección para agregar bloques').props.onChange({ target: { value: 's2' } }); h.render();
  assert.equal(h.state.selectedSectionId, 's2');
  button(h, 'Agregar bloque').props.onClick(); h.render();
  assert.equal(h.state.document.sections[0].blocks.length, 2);
  assert.equal(h.state.document.sections[1].blocks.length, 2);
  assert.deepEqual(plain(h.state.document.sections[1].blocks[1].content), { type: 'paragraph', text: '' });
});

test('section reordering retains block identities and existing boundary disabled states', async () => {
  const h = harness(); await h.ready();
  assert.equal(labelled(h, 'Subir sección 1').props.disabled, true);
  assert.equal(labelled(h, 'Bajar sección 2').props.disabled, true);
  labelled(h, 'Bajar sección 1').props.onClick(); h.render();
  assert.equal(h.state.document.sections[1].blocks[0].id, 'p1');
  assert.equal(h.state.document.sections[0].blocks[0].id, 'n1');
});

test('preview receives the current normalized document and returns without losing draft content', async () => {
  const h = harness(); await h.ready(); paragraph(h, '  Borrador  ');
  button(h, 'Vista previa').props.onClick(); h.render();
  assert.equal(h.tree.type.name, 'LegalDocumentPreview');
  assert.equal(h.tree.props.document.sections[0].blocks[0].text, 'Borrador');
  assert.equal(h.tree.props.hasChanges, true);
  h.tree.props.onBack(); h.render();
  assert.equal(h.state.document.sections[0].blocks[0].content.text, '  Borrador  ');
  assert.equal(h.calls.frames.length, 1);
});

test('saving precedes publication, refreshes the snapshot and clears dirty state on success', async () => {
  const h = harness(); await h.ready(); paragraph(h, 'Guardar');
  h.actions.handlePublish(); await settle(); h.render();
  assert.deepEqual(h.calls.order, ['load:terms', 'save:terms', 'publish:terms', 'load:terms']);
  assert.equal(h.calls.save[0].payload.content.sections[0].blocks[0].text, 'Guardar');
  assert.equal(h.state.hasChanges, false);
  assert.equal(h.state.feedbackError, false);
  assert.match(h.state.feedback, /Publicación confirmada/);
});

test('busy states preserve inert/disabled behavior and veto document changes', async () => {
  const h = harness(); await h.ready(); paragraph(h, 'Antes');
  const pending = deferred(); h.saveImpl = () => pending.promise;
  h.actions.handlePublish(); await settle(); h.render();
  assert.equal(h.state.busy, true);
  const container = nodes(h.expand(h.tree)).find(node => node.props['aria-labelledby'] === 'legal-description-label');
  assert.equal(container.props.inert, true); assert.equal(container.props['aria-busy'], true);
  assert.equal(button(h, 'Vista previa').props.disabled, true);
  assert.equal(button(h, 'Guardando y publicando…').props.disabled, true);
  paragraph(h, 'Bloqueado'); assert.equal(h.state.document.sections[0].blocks[0].content.text, 'Antes');
  pending.resolve({ draft: structuredClone(h.server), publishedAt: null }); await settle(); h.render();
  assert.equal(h.state.busy, false);
});

test('save failure never publishes, keeps the draft and permits retry', async () => {
  const h = harness(); await h.ready(); paragraph(h, 'Pendiente');
  h.saveImpl = async () => { throw new Error('Fallo guardado'); };
  h.actions.handlePublish(); await settle(); h.render();
  assert.equal(h.calls.publish.length, 0); assert.equal(h.state.feedbackError, true);
  assert.equal(h.state.document.sections[0].blocks[0].content.text, 'Pendiente');
  assert.match(h.state.feedback, /No se guardó el borrador/);
  h.saveImpl = null; h.actions.handlePublish(); await settle(); h.render();
  assert.equal(h.calls.publish.length, 1); assert.equal(h.state.feedbackError, false);
});

test('publication failure preserves saved draft and retry retains the existing save/publish sequence', async () => {
  const h = harness(); await h.ready(); paragraph(h, 'Guardado');
  h.publishImpl = async () => { throw new Error('Fallo publicar'); };
  h.actions.handlePublish(); await settle(); h.render();
  assert.match(h.state.feedback, /borrador se guardó/); assert.equal(h.state.busy, false);
  h.publishImpl = null; h.actions.handlePublish(); await settle(); h.render();
  assert.equal(h.calls.save.length, 2); assert.equal(h.calls.publish.length, 2);
  assert.equal(h.state.feedbackError, false);
});

test('double click does not duplicate publication and invalid documents cannot publish', async () => {
  const h = harness(); await h.ready(); paragraph(h, '');
  assert.equal(button(h, 'Guardar y publicar').props.disabled, true);
  h.actions.handlePublish(); assert.equal(h.calls.save.length, 0);
  paragraph(h, 'Válido'); const pending = deferred(); h.publishImpl = () => pending.promise;
  h.actions.handlePublish(); h.actions.handlePublish(); await settle();
  assert.equal(h.calls.save.length, 1); assert.equal(h.calls.publish.length, 1);
  pending.resolve('Confirmado'); await settle();
});

test('dirty exit shows existing confirmation, continuing preserves content and explicit exit navigates once', async () => {
  const h = harness(); await h.ready(); paragraph(h, 'No perder');
  button(h, 'Cancelar').props.onClick(); h.render();
  assert.equal(h.state.showExitConfirmation, true); assert.deepEqual(h.calls.push, []);
  const dialog = nodes(h.expand(h.tree)).find(node => node.props.role === 'dialog');
  assert.equal(dialog.props['aria-describedby'], 'discard-changes-description');
  button(h, 'Seguir editando').props.onClick(); h.render();
  assert.equal(h.state.showExitConfirmation, false);
  assert.equal(h.state.document.sections[0].blocks[0].content.text, 'No perder');
  h.actions.cancelChanges(); h.render(); button(h, 'Salir').props.onClick(); h.render();
  assert.deepEqual(h.calls.push, ['/contenido']);
});

test('clean cancellation keeps the existing terminal navigation without confirmation', async () => {
  const h = harness(); await h.ready(); h.actions.cancelChanges(); h.render();
  assert.deepEqual(h.calls.push, ['/contenido']); assert.equal(h.state.showExitConfirmation, false);
});

test('privacy keeps its existing service selection and preview variant', async () => {
  const h = harness({ connectTerms: false, connectPrivacy: true, variant: 'privacy', documentName: 'Privacidad' });
  await h.ready(); paragraph(h, 'Privacidad editada');
  h.actions.handlePublish(); await settle(); h.render();
  assert.deepEqual(h.calls.order, ['load:privacy', 'save:privacy', 'publish:privacy', 'load:privacy']);
  h.actions.handlePreview(); h.render(); assert.equal(h.tree.props.variant, 'privacy');
});

test('initial load errors retain error/loading output and abort cleanup', async () => {
  const h = harness(); h.loadImpl = async () => { throw new Error('No disponible'); };
  await h.ready(); assert.equal(h.state.loading, false); assert.equal(h.state.loadError, 'No disponible');
  assert.ok(text(h.expand(h.tree)).includes('Reintentar'));
  const signal = h.calls.load[0].signal; h.unmount(); assert.equal(signal.aborted, true);
});
