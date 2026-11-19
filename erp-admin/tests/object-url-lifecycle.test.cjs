const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const compile = text => ts.transpileModule(text, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const source = file => ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);

// Isolated effect/commit harness, not a browser or a React renderer.
function lifecycle(initial = []) {
  let cursor = 0, pending = [], api, nextId = 0;
  const slots = [], effects = new Map(), live = new Set(), created = [], revoked = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = {
    useRef(value) { const index = cursor++; return slots[index] ??= { current: value }; },
    useCallback(value, deps) {
      const index = cursor++;
      if (!slots[index] || !same(slots[index].deps, deps)) slots[index] = { value, deps };
      return slots[index].value;
    },
    useEffect(setup, deps) {
      const index = cursor++;
      if (!effects.has(index) || !same(effects.get(index).deps, deps)) pending.push({ index, setup, deps });
    },
  };
  const url = {
    createObjectURL() { const value = 'blob:owned-' + ++nextId; created.push(value); live.add(value); return value; },
    revokeObjectURL(value) {
      assert.ok(live.delete(value), 'foreign or duplicate revoke: ' + value);
      revoked.push(value);
    },
  };
  const exports = {};
  vm.runInNewContext(compile(fs.readFileSync('src/hooks/useOwnedObjectUrls.ts', 'utf8')), {
    exports, URL: url, require: name => { assert.equal(name, 'react'); return react; },
  });
  const render = urls => { cursor = 0; pending = []; api = exports.useOwnedObjectUrls(urls); return api; };
  const commit = () => {
    for (const effect of pending) {
      effects.get(effect.index)?.cleanup?.();
      effects.set(effect.index, { ...effect, cleanup: effect.setup() });
    }
    pending = [];
  };
  const update = urls => { render(urls); commit(); };
  const unmount = () => { for (const effect of effects.values()) effect.cleanup?.(); };
  const replay = () => {
    unmount();
    for (const effect of effects.values()) effect.cleanup = effect.setup();
  };
  update(initial);
  return { get api() { return api; }, render, commit, update, unmount, replay, live, created, revoked };
}

function flow(file, handlerNames, context) {
  const sf = source(file);
  const component = sf.statements.find(node => ts.isFunctionDeclaration(node) && node.body &&
    node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword));
  const componentStatements = component.body.statements.filter(node => ts.isVariableStatement(node) &&
    node.declarationList.declarations.some(item => handlerNames.includes(item.name.getText(sf))));
  assert.equal(componentStatements.length, handlerNames.length);
  const helpers = sf.statements.filter(node => !ts.isImportDeclaration(node) && node !== component).map(node => node.getText(sf));
  const sandbox = { exports: {}, ...context };
  const handlers = vm.runInNewContext(compile(helpers.concat(componentStatements.map(node => node.getText(sf)),
    '({' + handlerNames.join(',') + '});').join('\n')), sandbox);
  return { handlers, sandbox };
}
const file = (name = 'image.jpg', type = 'image/jpeg') => ({ name, type, size: 100 });
const event = value => ({ target: { files: [value], value: 'selected' } });

// These tests execute the production hook and production handler source with local spies.
test('replacement waits for commit, then releases only the old preview', () => {
  const h = lifecycle();
  const first = h.api.createObjectURL(file()); h.update([first]);
  const second = h.api.createObjectURL(file());
  h.render([second]);
  assert.equal(h.revoked.length, 0);
  h.commit();
  assert.deepEqual(h.revoked, [first]);
  assert.ok(h.live.has(second));
  h.unmount(); assert.equal(h.live.size, 0);
});

test('removal and remote/data reset release owned previews after commit', () => {
  const h = lifecycle();
  const first = h.api.createObjectURL(file()), second = h.api.createObjectURL(file());
  h.update([first, second]); h.update([second]);
  assert.deepEqual(h.revoked, [first]);
  h.update(['https://example.test/image.jpg', 'data:image/png;base64,abc', '/image.png', 'blob:foreign']);
  assert.deepEqual(h.revoked, [first, second]);
  h.unmount(); assert.equal(h.revoked.length, 2);
});

test('temporary dimension URLs survive unrelated commits until explicitly released', () => {
  const h = lifecycle();
  const temporary = h.api.createTemporaryObjectURL(file());
  h.update([]); h.update([]); assert.ok(h.live.has(temporary));
  h.api.releaseObjectURL(temporary); h.api.releaseObjectURL(temporary);
  assert.deepEqual(h.revoked, [temporary]);
  h.unmount();
});

test('unmount releases displayed, temporary and not-yet-committed URLs exactly once', () => {
  const h = lifecycle();
  const visible = h.api.createObjectURL(file()); h.update([visible]);
  h.api.createTemporaryObjectURL(file()); h.api.createObjectURL(file());
  h.unmount(); h.unmount();
  assert.equal(h.live.size, 0); assert.equal(h.revoked.length, 3);
  assert.throws(() => h.api.createObjectURL(file()), /after unmount/);
  assert.equal(h.created.length, 3);
});

test('uncommitted unused allocations and rejected selections are released safely', () => {
  const h = lifecycle();
  const visible = h.api.createObjectURL(file()); h.update([visible]);
  const rejected = h.api.createObjectURL(file()); h.api.releaseObjectURL(rejected);
  h.api.createObjectURL(file()); h.update([visible]);
  assert.equal(h.live.size, 1); assert.ok(h.live.has(visible));
  h.api.releaseObjectURL('blob:foreign');
  h.unmount(); assert.equal(h.created.length, h.revoked.length);
});

test('repeated replacement leaves no orphan resources', () => {
  const h = lifecycle();
  for (let index = 0; index < 100; index++) {
    const url = h.api.createObjectURL(file()); h.update([url]);
    assert.equal(h.live.size, 1);
  }
  h.unmount(); assert.equal(h.created.length, 100); assert.equal(h.revoked.length, 100);
});

test('effect setup-cleanup-setup replay permits subsequent event-created previews', () => {
  const h = lifecycle(['https://example.test/existing.jpg']); h.replay();
  const url = h.api.createObjectURL(file()); h.update([url]);
  assert.ok(h.live.has(url)); h.unmount(); assert.equal(h.live.size, 0);
});

test('Services actual replace, remove, delete and reset handlers retire local resources', async () => {
  const h = lifecycle(); let state = [{ id: 'one', isNew: true, image: '/remote.jpg' }];
  const f = flow('src/features/contenido/components/ServicesEditorPage.tsx',
    ['handleImageChange', 'handleRemoveImage', 'handleDelete'], {
      services: state, URL: {}, createObjectURL: blob => h.api.createObjectURL(blob),
      setServices: update => { state = update(state); f.sandbox.services = state; },
      setSelectedFiles: () => {}, setDeletedServices: () => {},
    });
  const commit = () => h.update(state.map(service => service.image));
  f.handlers.handleImageChange('one', event(file())); commit(); const first = state[0].image;
  f.handlers.handleImageChange('one', event(file())); assert.equal(h.revoked.length, 0); commit();
  assert.ok(h.revoked.includes(first));
  f.handlers.handleRemoveImage('one'); commit(); assert.equal(h.live.size, 0);
  f.handlers.handleImageChange('one', event(file())); commit();
  await f.handlers.handleDelete('one'); commit(); assert.equal(h.live.size, 0);
  state = [{ id: 'two', isNew: false, image: '/remote.jpg' }]; f.sandbox.services = state;
  f.handlers.handleImageChange('two', event(file())); commit();
  state = [{ id: 'two', image: 'https://example.test/saved.jpg' }]; commit();
  h.unmount(); assert.equal(h.created.length, h.revoked.length);
});

function hero() {
  const h = lifecycle(); let images = []; const readers = []; let timestamp = 0;
  class FakeImage {
    naturalWidth = 1440; naturalHeight = 600;
    constructor() { readers.push(this); }
    set src(value) { this.url = value; }
  }
  const f = flow('src/features/contenido/components/HeroBannerEditorPage.tsx',
    ['handleAddImage', 'handleChangeImage', 'handleDeleteImage'], {
      Image: FakeImage, Date: { now: () => ++timestamp }, images, activeIndex: 0,
      createObjectURL: blob => h.api.createObjectURL(blob),
      createTemporaryObjectURL: blob => h.api.createTemporaryObjectURL(blob),
      releaseObjectURL: url => h.api.releaseObjectURL(url),
      setImages: update => { images = update(images); f.sandbox.images = images; },
      setErrors: () => {}, setActiveIndex: () => {}, setDeletedIds: () => {},
    });
  return { h, f, readers, get images() { return images; }, commit: () => h.update(images.map(image => image.src)) };
}

test('Hero actual add/replace/delete preserves the active URL until commit', async () => {
  const x = hero();
  let pending = x.f.handlers.handleAddImage(event(file())); x.commit();
  assert.equal(x.h.live.size, 1); x.readers.at(-1).onload(); await pending; x.commit();
  const first = x.images[0].src;
  pending = x.f.handlers.handleChangeImage(event(file()), x.images[0].id);
  x.readers.at(-1).onload(); await pending;
  assert.ok(x.h.live.has(first)); x.commit(); assert.ok(!x.h.live.has(first));
  pending = x.f.handlers.handleAddImage(event(file())); x.readers.at(-1).onload(); await pending; x.commit();
  x.f.handlers.handleDeleteImage(x.images[0].id); x.commit(); assert.equal(x.h.live.size, 1);
  x.f.handlers.handleDeleteImage(x.images[0].id); x.commit(); assert.equal(x.h.live.size, 1);
  x.h.unmount(); assert.equal(x.h.created.length, x.h.revoked.length);
});

test('Hero rejected files and failed readers leave no allocated URL', async () => {
  const x = hero();
  await x.f.handlers.handleAddImage(event(file('bad.gif', 'image/gif')));
  assert.equal(x.h.created.length, 0);
  const pending = x.f.handlers.handleAddImage(event(file()));
  x.readers.at(-1).onerror(); await pending; x.commit();
  assert.equal(x.h.live.size, 0); x.h.unmount();
});

test('Hero dimensions finishing after unmount cannot allocate a new preview', async () => {
  const x = hero(); const pending = x.f.handlers.handleAddImage(event(file()));
  x.h.unmount(); assert.equal(x.h.live.size, 0);
  x.readers.at(-1).onload(); await pending;
  assert.equal(x.h.created.length, 1); assert.equal(x.h.revoked.length, 1);
});

test('Hero reader constructor failure releases its temporary resource', async () => {
  const x = hero(); x.f.sandbox.Image = class { constructor() { throw new Error('decode failed'); } };
  await x.f.handlers.handleAddImage(event(file()));
  assert.equal(x.h.live.size, 0); assert.equal(x.h.created.length, x.h.revoked.length);
  x.h.unmount();
});

test('ProductForm actual rejection and removal preserve remote URLs and release local ones', () => {
  const h = lifecycle(); let images = [{ id: 'remote', previewUrl: '/remote.jpg' }]; const values = [];
  const validation = {};
  vm.runInNewContext(compile(fs.readFileSync('src/features/productos/utils/image-validation.ts', 'utf8')), { exports: validation });
  let id = 0;
  const f = flow('src/features/productos/components/ProductForm.tsx', ['handleFilesSelected', 'handleRemoveImage'], {
    ...validation, images, crypto: { randomUUID: () => String(++id) },
    currentImageUrls: ['/remote.jpg'], setValue: (...args) => values.push(args), setImageError: () => {},
    createObjectURL: blob => h.api.createObjectURL(blob), releaseObjectURL: url => h.api.releaseObjectURL(url),
    setImages: update => { images = update(images); f.sandbox.images = images; },
  });
  const commit = () => h.update(images.map(image => image.previewUrl));
  f.handlers.handleFilesSelected([file(), file('bad.gif', 'image/gif')]);
  assert.equal(images.length, 1); assert.equal(h.live.size, 0);
  f.handlers.handleFilesSelected([file()]); commit(); const local = images[1];
  f.handlers.handleRemoveImage(local.id); assert.ok(h.live.has(local.previewUrl)); commit();
  assert.equal(h.live.size, 0);
  f.handlers.handleRemoveImage('remote'); commit(); assert.equal(values[0][0], 'imageUrls');
  f.handlers.handleFilesSelected([file(), file()]); commit();
  h.unmount(); assert.equal(h.created.length, h.revoked.length);
});
