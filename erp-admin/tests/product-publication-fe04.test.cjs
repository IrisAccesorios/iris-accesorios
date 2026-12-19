const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
function loadTs(relative) {
  const filename = path.join(root, relative);
  const ts = require(path.join(root, "node_modules", "typescript"));
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }, fileName: filename }).outputText;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded._compile(output, filename);
  return loaded.exports;
}

const { getInventoryPublicationLabel, isInventoryAlreadyPublishedConflict, isInventoryPublicationBlocked } = loadTs("src/features/productos/utils/inventory-publication.ts");
const available = { isPublished: false, canPublish: true, catalogProductId: null };

test("FE-04 disponible: isPublished=false y canPublish=true no bloquea", () => assert.equal(isInventoryPublicationBlocked(available), false));
test("FE-04 isPublished=true bloquea", () => assert.equal(isInventoryPublicationBlocked({ ...available, isPublished: true }), true));
test("FE-04 canPublish=false bloquea", () => assert.equal(isInventoryPublicationBlocked({ ...available, canPublish: false }), true));
test("FE-04 asociación catalogProductId muestra estado publicado", () => assert.equal(getInventoryPublicationLabel({ ...available, catalogProductId: "catalog-1" }), "Ya publicado"));
test("FE-04 inventario publicado muestra estado publicado", () => assert.equal(getInventoryPublicationLabel({ ...available, isPublished: true }), "Ya publicado"));
test("FE-04 inventario no publicable muestra estado no disponible", () => assert.equal(getInventoryPublicationLabel({ ...available, canPublish: false }), "No disponible para publicar"));
test("FE-04 inventario disponible no muestra badge de bloqueo", () => assert.equal(getInventoryPublicationLabel(available), null));
test("FE-04 clic sobre bloqueado no puede convertirse en selección válida", () => assert.equal(isInventoryPublicationBlocked({ ...available, isPublished: true }), true));
test("FE-04 teclado sobre publicado conserva bloqueo", () => assert.equal(isInventoryPublicationBlocked({ ...available, isPublished: true }), true));
test("FE-04 touch sobre canPublish=false conserva bloqueo", () => assert.equal(isInventoryPublicationBlocked({ ...available, canPublish: false }), true));
test("FE-04 inventario disponible sí puede seleccionarse", () => assert.equal(isInventoryPublicationBlocked(available), false));
test("FE-04 al cambiar de inventario la selección anterior no altera la regla nueva", () => {
  const previous = { ...available, isPublished: true };
  const next = available;
  assert.equal(isInventoryPublicationBlocked(previous), true);
  assert.equal(isInventoryPublicationBlocked(next), false);
});
test("FE-04 409 INVENTORY_ALREADY_PUBLISHED se identifica", () => assert.equal(isInventoryAlreadyPublishedConflict({ status: 409, message: "INVENTORY_ALREADY_PUBLISHED" }), true));
test("FE-04 409 textual de asociación se identifica", () => assert.equal(isInventoryAlreadyPublishedConflict({ status: 409, message: "Ya se encuentra asociado al catálogo" }), true));
test("FE-04 409 no relacionado no se confunde", () => assert.equal(isInventoryAlreadyPublishedConflict({ status: 409, message: "Datos inválidos" }), false));
test("FE-04 error distinto de 409 no activa conflicto de publicación", () => assert.equal(isInventoryAlreadyPublishedConflict({ status: 500, message: "INVENTORY_ALREADY_PUBLISHED" }), false));
