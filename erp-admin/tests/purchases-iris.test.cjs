const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

const src = path.resolve(__dirname, "../src");
const purchases = "features/compras";
const cache = new Map();

function load(file) {
  if (cache.has(file)) return cache.get(file);
  const filename = path.join(src, file);
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const run = vm.runInNewContext(`(function(require, module, exports) { ${source}\n })`, {
    File, FormData, URLSearchParams, Error, fetch: (...args) => globalThis.fetch(...args),
  }, { filename });
  run((specifier) => {
    if (specifier.startsWith("@/") || specifier.startsWith(".")) {
      const target = specifier.startsWith("@/") ? specifier.slice(2) : path.join(path.dirname(file), specifier);
      return load(fs.existsSync(path.join(src, target + ".ts")) ? target + ".ts" : target + ".tsx");
    }
    return require(specifier);
  }, module, module.exports);
  cache.set(file, module.exports);
  return module.exports;
}

const { editPurchaseSchema, newProductSchema, restockRowsSchema } = load(`${purchases}/schemas/purchaseForm.schema.ts`);
const { getPurchaseChanges } = load(`${purchases}/utils/getPurchaseChanges.ts`);
const { toPurchaseVariantRequest, toRestockRow, getRestockVariants, resolvePurchaseCatalog } = load(`${purchases}/utils/purchase-variants.ts`);
const { mapPurchaseRowErrors } = load(`${purchases}/utils/purchase-row-errors.ts`);
const { createNewProductPurchase, updatePurchase, createRestockPurchase, getRestockPreview, PurchasesServiceError } = load(`${purchases}/services/purchases.service.ts`);
const { RestockTable } = load(`${purchases}/components/form/RestockTable.tsx`);
const { VariantRow } = load(`${purchases}/components/form/VariantRow.tsx`);

const plain = (value) => JSON.parse(JSON.stringify(value));
const red = Object.freeze({
  id: "purchase-row-red", size: null, color: null, material: "Oro", colorBase: "Dorado",
  colorDetail: "Rojo", quantity: "10", unitCost: "5.00",
});
const blue = Object.freeze({ ...red, id: "purchase-row-blue", colorDetail: "Azul", quantity: "5", unitCost: "5.50" });
const legacy = Object.freeze({ id: "legacy", size: "M", color: "#aa0000", quantity: "2", unitCost: "3" });
const invoice = new File(["test"], "factura.pdf", { type: "application/pdf" });
const product = {
  name: "Anillo Iris", brand: "Iris", category: "7", gender: "EMPTY", catalogContext: "b", invoice,
};
const original = Object.freeze({
  date: "2026-11-25", supplierId: "supplier", productName: product.name, brand: product.brand,
  categoryId: product.category, gender: null, catalogContext: "b", variants: [red, blue],
});

function changes(variants, options = {}) {
  return getPurchaseChanges(original, { ...original, variants }, options.invoice ?? null, options.removeInvoice ?? false);
}

test("Nueva compra Iris envía catálogo b y dos variantes completas con talla y color nulos", async (context) => {
  assert.equal(newProductSchema.safeParse({ ...product, variants: [red, blue] }).success, true);
  const variants = [red, blue].map((row) => toPurchaseVariantRequest(row, "b"));
  context.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "/api/purchases/new-product");
    assert.equal(init.method, "POST");
    const payload = JSON.parse(init.body);
    assert.equal(payload.catalogContext, "b");
    assert.equal(payload.gender, null);
    assert.deepEqual(payload.variants, [
      { size: null, color: null, material: "Oro", colorBase: "Dorado", colorDetail: "Rojo", quantity: 10, unitCost: 5 },
      { size: null, color: null, material: "Oro", colorBase: "Dorado", colorDetail: "Azul", quantity: 5, unitCost: 5.5 },
    ]);
    return Response.json({ success: true, data: { statusCode: 201, data: { reference: "CP-MOCK" } } });
  });
  const response = await createNewProductPurchase({
    supplierId: original.supplierId, purchaseDate: original.date,
    productName: product.name, categoryId: 7, brand: product.brand,
    catalogContext: "b", invoiceUrl: "/uploads/test.pdf", gender: null, variants,
  });
  assert.equal(response.reference, "CP-MOCK");
});

test("Iris requiere material y color base, admite detalle vacío y conserva talla/color en el catálogo a", () => {
  for (const field of ["material", "colorBase"]) {
    const result = newProductSchema.safeParse({ ...product, variants: [{ ...red, [field]: null }] });
    assert.ok(result.error.issues.some(({ path }) => String(path) === `variants,0,${field}`));
  }
  const withoutDetail = { ...red, colorDetail: " " };
  assert.equal(newProductSchema.safeParse({ ...product, variants: [withoutDetail] }).success, true);
  assert.equal(toPurchaseVariantRequest(withoutDetail, "b").colorDetail, null);
  assert.equal(newProductSchema.safeParse({ ...product, variants: [{ ...red, colorDetail: "a".repeat(51) }] }).success, false);
  assert.equal(newProductSchema.safeParse({ ...product, catalogContext: "a", variants: [legacy] }).success, true);
  assert.equal(newProductSchema.safeParse({ ...product, catalogContext: "a", variants: [{ ...legacy, size: null }] }).success, false);
  assert.deepEqual(plain(toPurchaseVariantRequest(legacy, "a")), { size: "M", color: "#AA0000", quantity: 2, unitCost: 3 });
  assert.equal(resolvePurchaseCatalog([legacy], "b"), "a");
});

test("duplicados se comparan con trim y sin distinguir mayúsculas, conservando valores al enviar", () => {
  const duplicate = { ...blue, material: " oro ", colorBase: "DORADO", colorDetail: " rojo " };
  const result = newProductSchema.safeParse({ ...product, invoice: null, variants: [red, duplicate] });
  assert.ok(result.error.issues.some(({ path, message }) => String(path) === "variants,1,row" && message.includes("repetida")));
  assert.equal(toPurchaseVariantRequest(duplicate, "b").material, " oro ");
  assert.equal(toPurchaseVariantRequest(duplicate, "b").colorDetail, " rojo ");
});

for (const [field, value] of [["material", "Plata"], ["colorBase", "Plateado"], ["colorDetail", "Verde"], ["quantity", "12"]]) {
  test(`PATCH de ${field} incluye solo el ID y la propiedad editada`, () => {
    assert.deepEqual(plain(changes([{ ...red, [field]: value }, blue]).patch), {
      variants: [{ id: red.id, [field]: field === "quantity" ? 12 : value }],
    });
  });
}

test("agregar y retirar filas serializa variantes nuevas sin id y removedItemIds separados", () => {
  const added = { ...blue, id: "new-draft", colorDetail: "Verde" };
  const result = changes([red, added]);
  assert.deepEqual(plain(result.patch), {
    removedItemIds: [blue.id],
    variants: [{ size: null, color: null, material: "Oro", colorBase: "Dorado", colorDetail: "Verde", quantity: 5, unitCost: 5.5 }],
  });
  assert.deepEqual(plain(result.variantIds), ["new-draft"]);
  assert.deepEqual(plain(changes([]).patch), { removedItemIds: [red.id, blue.id] });
});

test("Factura sin cambios se omite y desvincular envía null sin reenviar variantes", () => {
  assert.equal(changes(original.variants).hasChanges, false);
  const replacement = changes(original.variants, { invoice });
  assert.equal(replacement.hasChanges, true);
  assert.deepEqual(plain(replacement.patch), {});
  assert.deepEqual(plain(changes(original.variants, { removeInvoice: true }).patch), { invoiceUrl: null });
});

test("la edición admite costear una variante histórica incompleta sin rellenar atributos", () => {
  const previous = { ...red, colorDetail: null };
  const changed = { ...previous, unitCost: "8" };
  const result = editPurchaseSchema.safeParse({
    ...product, date: original.date, supplierId: original.supplierId,
    originalVariants: [previous], variants: [changed], replacementInvoice: null,
  });
  assert.equal(result.success, true);
  const patch = getPurchaseChanges({ ...original, variants: [previous] }, { ...original, variants: [changed] }, null, false).patch;
  assert.deepEqual(plain(patch), { variants: [{ id: red.id, unitCost: 8 }] });
});

test("Reabastecimiento usa inventoryDetailId y muestra el stock físico, reservado y disponible del Backend", async (context) => {
  const result = {
    inventory: { id: "inventory", productName: "Anillo Iris" },
    details: [
      { ...red, inventoryDetailId: "inventory-red", sku: "IRIS-R", quantity: undefined, currentUnitCost: 5, physicalStock: 12, reservedStock: 3, availableStock: 9 },
      { ...blue, inventoryDetailId: "inventory-blue", sku: "IRIS-A", quantity: undefined, currentUnitCost: 5.5, physicalStock: 6, reservedStock: 4, availableStock: 2 },
    ],
  };
  context.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("/preview-restock")) return Response.json({ success: true, data: { statusCode: 200, data: result } });
    assert.equal(url, "/api/purchases/replenishment");
    assert.deepEqual(JSON.parse(init.body).existingVariants, [{ inventoryDetailId: "inventory-blue", quantity: 3, unitCost: 5.5 }]);
    return Response.json({ data: { reference: "CP-RESTOCK" } });
  });
  const preview = await getRestockPreview("inventory");
  const rows = preview.details.map(toRestockRow);
  assert.deepEqual([rows[0].physicalStock, rows[0].reservedStock, rows[0].availableStock], [12, 3, 9]);
  rows[1].quantity = "3";
  rows[1].id = "arbitrary-local-id";
  assert.equal(restockRowsSchema("b").safeParse(rows).success, true);
  const payload = getRestockVariants(rows, "b");
  assert.equal(payload.newIds.length, 0);
  assert.deepEqual(plain(payload.existingIds), ["arbitrary-local-id"]);
  await createRestockPurchase({ inventoryId: "inventory", catalogContext: "b", ...payload.variants });
  const view = renderToStaticMarkup(React.createElement(RestockTable, {
    rows, catalogContext: "b", onChange() {}, onRemoveNew() {},
  }));
  assert.match(view, /Stock físico[\s\S]*Reservado[\s\S]*Disponible/);
  assert.match(view, /Material: Oro[\s\S]*Color detalle: Rojo[\s\S]*>12<.*>3<.*>9</);
  assert.match(view, /Color detalle: Azul/);
  assert.doesNotMatch(view, />null<|>undefined</);
});

test("Nueva compra Iris muestra el material fuera de la fila y permite agregar variantes", () => {
  const view = renderToStaticMarkup(React.createElement(VariantRow, {
    value: red,
    catalogContext: "b",
    sharedMaterial: true,
    showAddButton: true,
    onChange() {},
    onAdd() {},
  }));
  assert.doesNotMatch(view, /Material:|Talla:/);
  assert.match(view, /Color base:[\s\S]*Color de pieza o detalle[\s\S]*Cantidad:[\s\S]*Costo Unitario:/);
  assert.match(view, />Agregar variante<\/button>/);
});

test("la fila Iris muestra el atributo vigente que difiere del valor histórico", () => {
  const view = renderToStaticMarkup(React.createElement(VariantRow, {
    value: red, inventoryVariant: blue, catalogContext: "b", onChange() {},
  }));
  assert.match(view, /En inventario: Color detalle: Azul/);
  assert.match(view, /value="Rojo"/);
  assert.doesNotMatch(view, /Talla:/);
});

test("Caso A pendiente de Backend: conflicto fuera del PATCH se propaga y conserva el borrador", async (context) => {
  const added = Object.freeze({ ...red, id: "new-row" });
  const edit = { ...original, variants: [blue] };
  const result = getPurchaseChanges(edit, { ...edit, variants: [blue, added] }, null, false);
  assert.equal(result.patch.variants.length, 1);
  assert.equal(result.patch.removedItemIds, undefined);
  const before = plain(result.patch);
  context.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "/api/purchases/purchase");
    assert.equal(init.method, "PATCH");
    assert.deepEqual(JSON.parse(init.body), before);
    return Response.json({ success: false, error: {
      message: "La variante ya existe en el inventario",
      details: [{ field: "variants[0].colorDetail", message: "Combinación duplicada" }],
    } }, { status: 409 });
  });
  await assert.rejects(updatePurchase("purchase", result.patch), (error) => {
    assert.ok(error instanceof PurchasesServiceError);
    assert.equal(error.status, 409);
    assert.equal(error.message, "La variante ya existe en el inventario");
    assert.deepEqual(plain(mapPurchaseRowErrors(error.fields, { variants: result.variantIds }).rows), {
      "new-row": { colorDetail: "Combinación duplicada" },
    });
    return true;
  });
  assert.equal(added.colorDetail, "Rojo");
  assert.deepEqual(plain(result.patch), before);
});

test("Caso B pendiente de Backend: PATCH solo costo omite el Rojo histórico para preservar el Azul vigente", async (context) => {
  const result = changes([{ ...red, unitCost: "6.50" }, blue]);
  const liveVariant = { ...red, colorDetail: "Azul" };
  context.mock.method(globalThis, "fetch", async (_url, init) => {
    const patch = JSON.parse(init.body);
    assert.deepEqual(patch, { variants: [{ id: red.id, unitCost: 6.5 }] });
    // Este mock representa la preservación esperada una vez corregido Backend.
    Object.assign(liveVariant, patch.variants[0]);
    return Response.json({ data: { reference: "CP-COST" } });
  });
  await updatePurchase("purchase", result.patch);
  assert.equal(liveVariant.colorDetail, "Azul");
  assert.equal(liveVariant.unitCost, 6.5);
});
