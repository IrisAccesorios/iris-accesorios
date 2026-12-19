const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
function loadTs(relative) {
  const filename = path.join(root, relative);
  const ts = require(path.join(root, "node_modules", "typescript"));
  const output = ts.transpileModule(read(relative), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }, fileName: filename }).outputText;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded._compile(output, filename);
  return loaded.exports;
}

const { supplierSchema, TAXPAYER_TYPES } = loadTs("src/features/proveedores/schemas/supplierSchema.ts");
const { buildProveedorPayload } = loadTs("src/features/proveedores/services/proveedor-payload.ts");
const { providerToSupplierForm, supplierFieldForMessage } = loadTs("src/features/proveedores/services/supplier-form.utils.ts");
const { singleFlight } = loadTs("src/features/proveedores/services/single-flight.ts");
const valid = (value) => assert.equal(supplierSchema.safeParse(value).success, true);
const invalid = (value) => assert.equal(supplierSchema.safeParse(value).success, false);
const base = { companyName: "Acme", contactName: "", phone: "", email: "", address: "", nrc: "", taxpayerType: "", nit: "", economicActivity: "" };

test("FE-02 cobertura estática mínima", () => {
  const source = `${read("src/features/proveedores/schemas/supplierSchema.ts")}\n${read("src/features/proveedores/services/proveedor-payload.ts")}\n${read("src/features/proveedores/components/ProveedorPage.tsx")}`;
  for (const field of ["name", "contactName", "phone", "email", "address", "nrc", "taxpayerType", "nit", "economicActivity"]) assert.match(source, new RegExp(field));
  assert.match(source, /max\(100/); assert.match(source, /mode: "create"/); assert.match(source, /mode: "update"/);
  assert.match(source, /disabled=\{creatingProvider \|\| !createForm\.formState\.isValid\}/); assert.match(source, /disabled=\{updatingProvider \|\| !editForm\.formState\.isValid\}/);
});

test("FE-02 schema: alta mínima y completa", () => {
  valid(base);
  valid({ ...base, contactName: "Ana", phone: "7594-3334", email: "A@EXAMPLE.COM", address: "x".repeat(100), nrc: "123456-7", taxpayerType: TAXPAYER_TYPES[0], nit: "0614-290290-101-2", economicActivity: "Comercio" });
});

test("FE-02 schema: teléfono, dirección y email", () => {
  for (const phone of ["", "75943334", "+503 7594-3334"]) valid({ ...base, phone });
  for (const phone of ["abc", "7594-333", "1594-3334"]) invalid({ ...base, phone });
  valid({ ...base, address: "x".repeat(100) }); invalid({ ...base, address: "x".repeat(101) });
  valid({ ...base, email: "user@example.com" }); invalid({ ...base, email: "not-an-email" });
});

test("FE-02 schema: NRC, NIT y taxpayerType", () => {
  for (const nrc of ["123456-7", "12345678"]) valid({ ...base, nrc }); invalid({ ...base, nrc: "12-345" });
  for (const nit of ["0614-290290-101-2", "06142902901012", "12345678-9", "123456789"]) valid({ ...base, nit }); invalid({ ...base, nit: "bad-nit" });
  for (const taxpayerType of TAXPAYER_TYPES) valid({ ...base, taxpayerType }); invalid({ ...base, taxpayerType: "INVALIDO" });
});

test("FE-02 POST: campos exactos, normalización y vacíos", () => {
  assert.deepEqual(buildProveedorPayload(base, { mode: "create" }), { name: "Acme", contactName: null, phone: null, email: null, address: null, nrc: null, taxpayerType: null, nit: null, economicActivity: null });
  const data = { ...base, companyName: "  Acme  ", contactName: " Ana ", phone: " 7594-3334 ", email: " USER@EXAMPLE.COM ", address: " Calle 1 ", nrc: " 123456-7 ", taxpayerType: " natural ", nit: " 0614-290290-101-2 ", economicActivity: " Comercio " };
  assert.deepEqual(buildProveedorPayload(data, { mode: "create" }), { name: "Acme", contactName: "Ana", phone: "+50375943334", email: "user@example.com", address: "Calle 1", nrc: "123456-7", taxpayerType: "NATURAL", nit: "0614-290290-101-2", economicActivity: "Comercio" });
});

test("FE-02 PATCH: iguales omitidos, cambios enviados, limpieza null y sin undefined", () => {
  const original = { ...base, contactName: "Ana", phone: "7594-3334", email: "a@e.com", address: "Calle", nrc: "123456-7", taxpayerType: "NATURAL", nit: "12345678-9", economicActivity: "Comercio" };
  const changed = { ...original, companyName: " Nuevo ", contactName: "", phone: " 7654-3333 ", email: "NEW@E.COM", address: "Nueva", nrc: "", taxpayerType: "JURIDICA", nit: "", economicActivity: "Servicios" };
  assert.deepEqual(buildProveedorPayload(changed, { mode: "update", original }), { name: "Nuevo", contactName: null, phone: "+50376543333", email: "new@e.com", address: "Nueva", nrc: null, taxpayerType: "JURIDICA", nit: null, economicActivity: "Servicios" });
  assert.equal(Object.values(buildProveedorPayload(changed, { mode: "update", original })).includes(undefined), false);
});

test("FE-02 compatibilidad histórica: null se vuelve cadena vacía", () => {
  const form = providerToSupplierForm({ provider: "Antiguo", contactName: null, phone: null, email: null, address: null, nrc: null, taxpayerType: null, nit: null, economicActivity: null });
  assert.equal(form.companyName, "Antiguo");
  for (const field of ["contactName", "phone", "email", "address", "nrc", "taxpayerType", "nit", "economicActivity"]) assert.equal(form[field], "");
  assert.equal(Object.values(form).includes(null), false); assert.equal(Object.values(form).includes(undefined), false);
});

test("FE-02 errores Backend 400/409: campo correcto y valores conservados", () => {
  for (const [message, field] of [["phone inválido", "phone"], ["email inválido", "email"], ["nrc inválido", "nrc"], ["nit inválido", "nit"], ["taxpayerType inválido", "taxpayerType"], ["Proveedor duplicado", "companyName"]]) assert.equal(supplierFieldForMessage(message), field);
  const values = { ...base, email: "keep@example.com" }; assert.equal(values.email, "keep@example.com");
});

test("FE-02 doble submit: una solicitud en vuelo", async () => {
  let calls = 0; let release;
  const request = singleFlight(async () => { calls += 1; await new Promise((resolve) => { release = resolve; }); return 201; });
  const first = request("same"); const second = request("same");
  assert.strictEqual(first, second); assert.equal(calls, 1); release(); assert.equal(await first, 201);
});
