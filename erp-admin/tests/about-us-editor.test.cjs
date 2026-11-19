const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const editorFile = 'src/features/contenido/components/AboutUsEditor.tsx';
const ids = ['history', 'mission', 'vision'];
const media = id => ({ publicUrl: `https://example.test/${id}.png`, alt: `${id}.png`, widthPx: 1200, heightPx: 900 });
const initialBlocks = () => Object.fromEntries(ids.map(id => [id, { id, text: `Texto ${id}`, image: media(id) }]));
const file = name => ({ name, type: 'image/png', size: 100 });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
async function settle() { for (let i = 0; i < 40; i++) await Promise.resolve(); }

// Executes actual component functions/handlers with isolated React slots and JSX
// records. This verifies logic and element contracts, not browser DOM behavior.
function harness() {
  const slots = [];
  let cursor = 0;
  let renderingEditor = false;
  const pendingEffects = [];
  const modules = new Map();
  const calls = { load: [], save: [], publish: 0, dirty: [], preview: [] };
  const liveUrls = new Set();
  const revokedUrls = [];
  const frames = [];
  let sequence = 0;
  const h = { calls, liveUrls, revokedUrls, frames, actions: null, state: null,
    blocks: initialBlocks(), saveImpl: null, publishImpl: null, loadImpl: null, failImage: false };
  const api = {
    async loadAboutUsDraft(_fetch, signal) {
      calls.load.push(signal);
      return h.loadImpl ? h.loadImpl(signal) : structuredClone(h.blocks);
    },
    async saveAboutUsBlock(id, patch) {
      calls.save.push({ id, patch });
      if (h.saveImpl) return h.saveImpl(id, patch);
      const updated = { ...h.blocks[id], text: patch.text ?? h.blocks[id].text,
        image: patch.image ? media('saved-' + patch.image.name) : h.blocks[id].image };
      h.blocks[id] = updated;
      return updated;
    },
    async publishAboutUsDraft() {
      calls.publish++;
      return h.publishImpl ? h.publishImpl() : 'Publicación confirmada';
    },
  };
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!slots[i]) slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, value => {
        slots[i].value = typeof value === 'function' ? value(slots[i].value) : value;
      }];
    },
    useRef(initial) {
      if (!renderingEditor) return { current: initial };
      const i = cursor++;
      return slots[i] ??= { current: initial };
    },
    useMemo(compute) { cursor++; return compute(); },
    useEffect(effect, deps) {
      const i = cursor++;
      const previous = slots[i];
      if (!previous || deps.some((value, index) => value !== previous.deps[index])) {
        pendingEffects.push(() => {
          previous?.cleanup?.();
          slots[i] = { deps, cleanup: effect() };
        });
      }
    },
  };
  const jsx = (type, props, key) => ({ type, props, key });
  function load(relative) {
    if (modules.has(relative)) return modules.get(relative);
    const exports = {};
    modules.set(relative, exports);
    let source = fs.readFileSync(path.join(root, relative), 'utf8');
    if (relative === editorFile) {
      const marker = '  if (loading || loadError) {';
      assert.ok(source.includes(marker));
      source = source.replace(marker, `
        __capture({ updateText, selectImage, saveSection, handlePublish, closePreview, reloadDraft },
          { sections, savedBlocks, saveErrors, loading, loadError, publishing, publicationNotice, showPreview, savingRef, publishingRef });
${marker}`);
      // Before extraction, expose the existing local components in this VM only.
      if (source.includes('function AboutSectionCard(')) {
        source += '\nexports.__local = { AboutSectionCard, AboutUsPreview };';
      }
    }
    const compiled = ts.transpileModule(source, { fileName: relative, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    } }).outputText;
    vm.runInNewContext(compiled, {
      exports, Error, Set, AbortController, fetch: () => { throw new Error('Unexpected network request'); },
      __capture(actions, state) { h.actions = actions; h.state = state; },
      URL: {
        createObjectURL() { const url = `blob:about-${++sequence}`; liveUrls.add(url); return url; },
        revokeObjectURL(url) { liveUrls.delete(url); revokedUrls.push(url); },
      },
      requestAnimationFrame(callback) { frames.push(callback); },
      window: { Image: class {
        naturalWidth = 1200;
        naturalHeight = 900;
        set src(_value) { if (h.failImage) this.onerror(); else this.onload(); }
      } },
      require(specifier) {
        if (specifier === 'react') return react;
        if (specifier === 'react/jsx-runtime') return { jsx, jsxs: jsx };
        if (specifier === '@/lib/upload-limits') return load('src/lib/upload-limits.ts');
        if (specifier === 'next/image') return { default: 'NextImage', __esModule: true };
        if (specifier === 'next/link') return { default: 'NextLink', __esModule: true };
        if (specifier === 'lucide-react') return new Proxy({}, { get: (_, name) => `Icon:${String(name)}` });
        if (specifier.endsWith('/hooks/useUnsavedChangesWarning')) return { useUnsavedChangesWarning: dirty => calls.dirty.push(dirty) };
        if (specifier.endsWith('/hooks/usePreviewDialog')) return { usePreviewDialog: (ref, back) => calls.preview.push({ ref, back }) };
        if (specifier.endsWith('/services/about-us-api')) return api;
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
    cursor = 0;
    renderingEditor = true;
    let tree;
    try { tree = editor.default(); } finally { renderingEditor = false; }
    for (const effect of pendingEffects.splice(0)) effect();
    h.tree = tree;
    return tree;
  };
  h.component = name => editor.__local?.[name] ?? load(`src/features/contenido/components/${name}.tsx`)[name];
  h.unmount = () => { for (const slot of slots) slot?.cleanup?.(); };
  h.ready = async () => { h.render(); await settle(); return h.render(); };
  return h;
}

function nodes(tree) {
  if (tree == null || tree === false) return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (typeof tree !== 'object') return [];
  return [tree, ...nodes(tree.props?.children)];
}
function text(tree) {
  if (tree == null || tree === false) return '';
  if (Array.isArray(tree)) return tree.map(text).join('');
  return typeof tree === 'object' ? text(tree.props?.children) : String(tree);
}
function button(tree, label) {
  const result = nodes(tree).find(node => node.type === 'button' && text(node).includes(label));
  assert.ok(result, label);
  return result;
}
const sections = () => ids.map(id => ({ id, title: id, description: `Descripción ${id}`, text: `Texto ${id}`,
  image: { src: `https://example.test/${id}.png`, alt: id, name: `${id}.png`, width: 1200, height: 900 },
  imageFile: null, imageError: null }));
const imageEvent = selected => ({ target: { files: [selected], value: 'selected' } });

test('card sends raw text to the correct section callback exactly once', () => {
  const h = harness(), calls = [];
  const tree = h.component('AboutSectionCard')({ section: sections()[1], index: 1,
    onTextChange: (...args) => calls.push(args), onImageChange: async () => {} });
  const input = nodes(tree).find(node => node.type === 'textarea');
  assert.equal(input.props.id, 'mission-text');
  assert.equal(input.props.maxLength, 10000);
  input.props.onChange({ target: { value: '  nuevo texto  ' } });
  assert.deepEqual(calls, [['mission', '  nuevo texto  ']]);
});

test('card forwards image event identity once and retains its input contract', () => {
  const h = harness(), calls = [], event = imageEvent(file('replacement.png'));
  const tree = h.component('AboutSectionCard')({ section: sections()[2], index: 2,
    onTextChange() {}, onImageChange: async (...args) => { calls.push(args); } });
  const input = nodes(tree).find(node => node.type === 'input' && node.props.type === 'file');
  assert.equal(input.props.id, 'vision-image');
  assert.equal(input.props.accept, '.jpg,.jpeg,.png,image/jpeg,image/png');
  input.props.onChange(event);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'vision');
  assert.equal(calls[0][1], event);
});

test('card keeps section-specific errors, completeness, labels and image attributes', () => {
  const h = harness(), section = sections()[1];
  section.text = '   '; section.imageError = 'Imagen de misión inválida';
  const tree = h.component('AboutSectionCard')({ section, index: 1, saveError: 'No se guardó misión',
    onTextChange() {}, onImageChange: async () => {} });
  assert.ok(text(tree).includes('Incompleto'));
  assert.ok(text(tree).includes('No se guardó misión'));
  const input = nodes(tree).find(node => node.props.id === 'mission-image');
  assert.equal(input.props['aria-describedby'], 'mission-image-error');
  assert.equal(input.props['aria-invalid'], true);
  assert.equal(nodes(tree).find(node => node.props.id === 'mission-image-error').props.role, 'alert');
  const image = nodes(tree).find(node => node.type === 'NextImage');
  assert.equal(image.props.src, section.image.src);
  assert.equal(image.props.unoptimized, true);
});

test('editing a block changes only its draft and marks the editor dirty', async () => {
  const h = harness(); await h.ready();
  h.actions.updateText('mission', 'Nueva misión'); h.render();
  assert.equal(h.state.sections[1].text, 'Nueva misión');
  assert.equal(h.state.sections[0].text, 'Texto history');
  assert.equal(h.state.savedBlocks.mission.text, 'Texto mission');
  assert.equal(h.calls.dirty.at(-1), true);
});

test('image selection and replacement keep draft ownership and cleanup all owned URLs', async () => {
  const h = harness(); await h.ready();
  const first = file('first.png'), event = imageEvent(first);
  await h.actions.selectImage('history', event); h.render();
  assert.equal(event.target.value, '');
  assert.equal(h.state.sections[0].imageFile, first);
  assert.equal(h.state.sections[0].image.width, 1200);
  assert.equal(h.state.sections[0].image.src, 'blob:about-1');
  await h.actions.selectImage('history', imageEvent(file('second.png'))); h.render();
  assert.equal(h.state.sections[0].image.src, 'blob:about-2');
  assert.equal(h.liveUrls.size, 2); // Existing ownership retains prior previews until unmount.
  h.unmount();
  assert.equal(h.liveUrls.size, 0);
  assert.deepEqual(h.revokedUrls, ['blob:about-1', 'blob:about-2']);
});

test('invalid image and failed dimension read preserve the prior section image', async () => {
  const h = harness(); await h.ready();
  const original = h.state.sections[0].image.src;
  await h.actions.selectImage('history', imageEvent({ ...file('bad.txt'), type: 'text/plain' })); h.render();
  assert.equal(h.state.sections[0].image.src, original);
  assert.match(h.state.sections[0].imageError, /JPG, PNG o WebP/);
  assert.equal(h.liveUrls.size, 0);
  h.failImage = true;
  await h.actions.selectImage('history', imageEvent(file('broken.png'))); h.render();
  assert.equal(h.state.sections[0].image.src, original);
  assert.match(h.state.sections[0].imageError, /No pudimos abrir/);
  assert.deepEqual(h.revokedUrls, ['blob:about-1']);
});

test('opening and returning from preview retains the same three draft sections', async () => {
  const h = harness(); await h.ready();
  h.actions.updateText('vision', 'Visión editada'); h.render();
  const current = h.state.sections;
  button(h.tree, 'Vista previa').props.onClick(); h.render();
  assert.equal(h.tree.type.name, 'AboutUsPreview');
  assert.equal(h.tree.props.sections, current);
  assert.deepEqual(Array.from(h.tree.props.sections, section => section.id), ids);
  h.tree.props.onBack(); h.render();
  assert.equal(h.state.showPreview, false);
  assert.equal(h.state.sections, current);
  assert.equal(h.state.sections[2].text, 'Visión editada');
  assert.equal(h.frames.length, 1);
});

test('preview identifies sections by ID and preserves its callback and dialog contracts', () => {
  const h = harness(), data = sections(), calls = [];
  const tree = h.component('AboutUsPreview')({ sections: [data[2], data[0], data[1]], isComplete: true,
    publishing: false, notice: null, onBack: () => calls.push('back'), onPublish: () => calls.push('publish') });
  assert.equal(tree.props.role, 'dialog');
  assert.equal(tree.props['aria-modal'], 'true');
  assert.equal(tree.props['aria-labelledby'], 'preview-title');
  const images = nodes(tree).filter(node => node.type?.name === 'PreviewImage');
  assert.deepEqual(images.map(node => node.props.section.id), ['history', 'vision', 'mission']);
  button(tree, 'Volver al editor').props.onClick();
  button(tree, 'Publicar cambios').props.onClick();
  assert.deepEqual(calls, ['back', 'publish']);
  assert.equal(h.calls.preview.length, 1);
});

test('preview preserves incomplete warnings, publication notices and disabled states', () => {
  const h = harness(), data = sections(); data[0].image = null;
  const Preview = h.component('AboutUsPreview');
  const props = { sections: data, isComplete: false, publishing: false, notice: { kind: 'error', text: 'Error de publicación' }, onBack() {}, onPublish() {} };
  const tree = Preview(props);
  assert.equal(button(tree, 'Publicar cambios').props.disabled, true);
  assert.ok(text(tree).includes('Falta 1 imagen'));
  assert.ok(nodes(tree).some(node => node.props.role === 'alert' && text(node) === 'Error de publicación'));
  const busy = Preview({ ...props, isComplete: true, publishing: true, notice: { kind: 'success', text: 'Confirmado' } });
  assert.equal(button(busy, 'Volver al editor').props.disabled, true);
  assert.equal(button(busy, 'Publicando…').props.disabled, true);
  assert.ok(nodes(busy).some(node => node.props.role === 'status' && text(node) === 'Confirmado'));
  assert.equal(Preview({ ...props, sections: data.slice(0, 2) }), null);
});

test('saving a section sends only changed text and updates its saved snapshot', async () => {
  const h = harness(); await h.ready();
  h.actions.updateText('mission', 'Misión guardada'); h.render();
  assert.equal(await h.actions.saveSection('mission'), true); h.render();
  assert.equal(h.calls.save.length, 1);
  assert.equal(h.calls.save[0].id, 'mission');
  assert.equal(h.calls.save[0].patch.text, 'Misión guardada');
  assert.equal(h.calls.save[0].patch.image, undefined);
  assert.equal(h.state.savedBlocks.mission.text, 'Misión guardada');
  assert.equal(h.calls.dirty.at(-1), false);
});

test('in-flight section save is guarded without introducing new per-section loading UI', async () => {
  const h = harness(); await h.ready();
  const pending = deferred(); h.saveImpl = () => pending.promise;
  h.actions.updateText('history', 'Guardar'); h.render();
  const saving = h.actions.saveSection('history');
  assert.equal(h.state.savingRef.current.has('history'), true);
  assert.equal(await h.actions.saveSection('history'), false);
  assert.equal(h.calls.save.length, 1);
  pending.resolve({ ...h.blocks.history, text: 'Guardar' });
  assert.equal(await saving, true);
  assert.equal(h.state.savingRef.current.size, 0);
});

test('save failures remain attached to their section and clear on editing that section', async () => {
  const h = harness(); await h.ready();
  h.actions.updateText('mission', 'Cambios'); h.render();
  h.saveImpl = async () => { throw new Error('Error al guardar misión'); };
  assert.equal(await h.actions.saveSection('mission'), false); h.render();
  assert.equal(h.state.saveErrors.mission, 'Error al guardar misión');
  assert.equal(h.state.saveErrors.history, undefined);
  assert.equal(h.state.sections[1].text, 'Cambios');
  h.actions.updateText('mission', 'Corregido'); h.render();
  assert.equal(h.state.saveErrors.mission, undefined);
});

test('text edited during an in-flight save is not replaced by the saved response', async () => {
  const h = harness(); await h.ready();
  const pending = deferred(); h.saveImpl = () => pending.promise;
  h.actions.updateText('history', 'Enviado'); h.render();
  const saving = h.actions.saveSection('history');
  h.actions.updateText('history', 'Más reciente'); h.render();
  pending.resolve({ ...h.blocks.history, text: 'Enviado' });
  await saving; h.render();
  assert.equal(h.state.sections[0].text, 'Más reciente');
  assert.equal(h.state.savedBlocks.history.text, 'Enviado');
  assert.equal(h.calls.dirty.at(-1), true);
});

test('image replaced during an in-flight save retains the newer preview and file', async () => {
  const h = harness(); await h.ready();
  await h.actions.selectImage('history', imageEvent(file('first.png'))); h.render();
  const pending = deferred(); h.saveImpl = () => pending.promise;
  const saving = h.actions.saveSection('history');
  const next = file('next.png');
  await h.actions.selectImage('history', imageEvent(next)); h.render();
  pending.resolve({ ...h.blocks.history, image: media('saved-first') });
  await saving; h.render();
  assert.equal(h.state.sections[0].imageFile, next);
  assert.equal(h.state.sections[0].image.src, 'blob:about-2');
});

test('publication refuses incomplete sections and cannot start during a section save', async () => {
  const h = harness(); await h.ready();
  h.actions.updateText('history', '   '); h.render(); h.actions.handlePublish();
  await settle(); assert.equal(h.calls.publish, 0);
  h.actions.updateText('history', 'Válido'); h.render();
  const pending = deferred(); h.saveImpl = () => pending.promise;
  const saving = h.actions.saveSection('history');
  h.actions.handlePublish(); await settle();
  assert.equal(h.calls.publish, 0);
  pending.resolve({ ...h.blocks.history, text: 'Válido' }); await saving;
});

test('publication saves dirty blocks before publishing and preserves busy/back veto', async () => {
  const h = harness(); await h.ready();
  h.actions.updateText('history', 'Cambio'); h.render();
  button(h.tree, 'Vista previa').props.onClick(); h.render();
  const pending = deferred(); h.publishImpl = () => pending.promise;
  h.actions.handlePublish(); await settle(); h.render();
  assert.equal(h.calls.save.length, 1);
  assert.equal(h.calls.save[0].id, 'history');
  assert.equal(h.calls.publish, 1);
  assert.equal(h.state.publishing, true);
  h.actions.closePreview(); h.render();
  assert.equal(h.state.showPreview, true);
  pending.resolve('Publicación confirmada'); await settle(); h.render();
  assert.equal(h.state.publishing, false);
  assert.equal(h.state.publicationNotice.kind, 'success');
  assert.equal(h.state.publicationNotice.text, 'Publicación confirmada');
  assert.equal(h.calls.load.length, 2);
});

test('publication failure retains saved draft and retry avoids saving unchanged blocks again', async () => {
  const h = harness(); await h.ready();
  h.actions.updateText('mission', 'Borrador'); h.render();
  h.publishImpl = async () => { throw new Error('Publicación rechazada'); };
  h.actions.handlePublish(); await settle(); h.render();
  assert.equal(h.state.publicationNotice.kind, 'error');
  assert.equal(h.state.sections[1].text, 'Borrador');
  assert.equal(h.state.publishing, false);
  assert.equal(h.calls.save.length, 1);
  h.publishImpl = null;
  h.actions.handlePublish(); await settle(); h.render();
  assert.equal(h.calls.publish, 2);
  assert.equal(h.calls.save.length, 1);
  assert.equal(h.state.publicationNotice.kind, 'success');
});

test('save failure stops publication and retry preserves the edited draft', async () => {
  const h = harness(); await h.ready();
  h.actions.updateText('vision', 'Visión pendiente'); h.render();
  h.saveImpl = async () => { throw new Error('No se guardó'); };
  h.actions.handlePublish(); await settle(); h.render();
  assert.equal(h.calls.publish, 0);
  assert.equal(h.state.publicationNotice.kind, 'error');
  assert.equal(h.state.sections[2].text, 'Visión pendiente');
  h.saveImpl = null;
  h.actions.handlePublish(); await settle(); h.render();
  assert.equal(h.calls.publish, 1);
  assert.equal(h.state.publicationNotice.kind, 'success');
});

test('double publication click executes save and publication only once', async () => {
  const h = harness(); await h.ready();
  h.actions.updateText('history', 'Cambio único'); h.render();
  const pending = deferred(); h.publishImpl = () => pending.promise;
  h.actions.handlePublish(); h.actions.handlePublish();
  await settle();
  assert.equal(h.calls.save.length, 1);
  assert.equal(h.calls.publish, 1);
  pending.resolve('Confirmado'); await settle();
});

test('initial loading and abort retain existing lifecycle behavior', async () => {
  const h = harness(), pending = deferred(); h.loadImpl = () => pending.promise;
  h.render();
  assert.equal(h.state.loading, true);
  assert.ok(text(h.tree).includes('Cargando borrador'));
  const signal = h.calls.load[0];
  assert.equal(signal.aborted, false);
  h.unmount(); assert.equal(signal.aborted, true);
  pending.resolve(initialBlocks()); await settle(); h.render();
  assert.equal(h.state.sections.length, 0);
});
