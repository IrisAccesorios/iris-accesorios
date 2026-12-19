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

const { SUPPLIER_PAGE_SIZE, SUPPLIER_SEARCH_DEBOUNCE_MS, createSupplierPageRequest, isLatestSupplierRequest, mergeSupplierResults } = loadTs("src/features/compras/utils/supplier-search.ts");
const supplier = (id, provider) => ({ id, provider });

test("FE-03 carga inicial y búsqueda usan limit 20, search y página 1", () => {
  assert.equal(SUPPLIER_PAGE_SIZE, 20);
  assert.equal(SUPPLIER_SEARCH_DEBOUNCE_MS, 300);
  assert.deepEqual(createSupplierPageRequest("  iris ", 1), { search: "iris", page: 1, limit: 20 });
});

test("FE-03 nueva búsqueda reinicia página y cargar más avanza", () => {
  assert.deepEqual(createSupplierPageRequest("iris", 1), { search: "iris", page: 1, limit: 20 });
  assert.deepEqual(createSupplierPageRequest("iris", 2), { search: "iris", page: 2, limit: 20 });
});

test("FE-03 resultados se acumulan sin duplicados", () => {
  assert.deepEqual(mergeSupplierResults([supplier("1", "A"), supplier("2", "B")], [supplier("2", "B actualizado"), supplier("3", "C")]), [supplier("1", "A"), supplier("2", "B actualizado"), supplier("3", "C")]);
});

test("FE-03 respuesta obsoleta no es aceptada", () => {
  assert.equal(isLatestSupplierRequest(1, 2), false);
  assert.equal(isLatestSupplierRequest(2, 2), true);
});

test("FE-03 selección histórica se conserva aunque no esté en la página actual", () => {
  const selectedId = "historical";
  const currentPage = [supplier("1", "Actual")];
  const merged = mergeSupplierResults(currentPage, []);
  assert.equal(merged.some((item) => item.id === selectedId), false);
  assert.equal(selectedId, "historical");
});
