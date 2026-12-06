const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

const src = path.resolve(__dirname, "../src");
const equipo = "features/equipo";
const component = (name) => `${equipo}/components/${name}.tsx`;

function load(file, overrides = {}, globals = {}) {
  const filename = path.join(src, file);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const exports = {};
  const run = vm.runInThisContext(
    `(function(require, exports, process) { ${outputText}\n })`,
    { filename },
  );
  run((id) => {
    if (Object.hasOwn(overrides, id)) return overrides[id];
    if (!id.startsWith("@/") && !id.startsWith(".")) return require(id);
    const target = id.startsWith("@/") ? id.slice(2) : path.join(path.dirname(file), id);
    const source = [".ts", ".tsx", "/index.ts"]
      .map((extension) => target + extension)
      .find((candidate) => fs.existsSync(path.join(src, candidate)));
    assert.ok(source, `No se encontró ${id} desde ${file}`);
    return load(source, overrides, globals);
  }, exports, globals.process ?? process);
  return exports;
}

const { agregarPersonaSchema } = load(`${equipo}/schemas/equipo.schema.ts`);
const roles = [
  { id: "b55155e6-83b4-4201-846e-9d9d4ee08703", name: "EMPLEADO" },
  { id: "d61da1ca-2da4-4772-b883-6ef78853088a", name: "ADMIN" },
];
const modules = [
  { code: "purchases", label: "Compras" },
  { code: "inventory", label: "Inventario" },
];
const temporaryPassword = "Fake$Credential1";
const mockSuccess = {
  success: true,
  data: {
    status: "success",
    message: "Usuario creado exitosamente",
    data: { username: "camila.reyes_1" },
    temporaryPassword,
  },
};

function renderForm(role, overrides = {}) {
  const draft = {
    nombre: "Camila",
    apellido: "Reyes",
    username: " Camila.Reyes_1 ",
    correo: " Camila.Reyes@GMAIL.COM ",
    rol: role.id,
    telefono: "7123-4567",
    ...overrides,
  };

  let error = null;
  let result = null;
  let closed = 0;
  let stateIndex = 0;
  const { useCreateUser } = load(`${equipo}/hooks/useCreateUser.ts`, {
    react: { useState: (initial) => initial === null
      ? [error, (next) => { error = next; }]
      : [false, () => {}] },
  });
  const { AgregarPersonaModal } = load(component("AgregarPersonaModal"), {
    react: {
      useCallback: (callback) => callback,
      useEffect: () => {},
      useId: () => "username-error",
      useState: () => [[modules, ["purchases", "inventory"], false, null][stateIndex++], () => {}],
    },
    "react-hook-form": {
      Controller: () => null,
      useWatch: () => draft.rol,
      useForm: ({ resolver, defaultValues }) => {
        const parsed = agregarPersonaSchema.safeParse(draft);
        const fieldErrors = parsed.success ? {} : parsed.error.flatten().fieldErrors;
        return {
          register: (name) => ({ name, defaultValue: draft[name] }),
          control: {},
          reset: () => Object.assign(draft, defaultValues),
          formState: {
            isValid: parsed.success,
            errors: Object.fromEntries(Object.entries(fieldErrors)
              .map(([name, [message]]) => [name, { message }])),
          },
          handleSubmit: (submit) => async () => {
            const { values, errors } = await resolver(draft, {}, {});
            if (!Object.keys(errors).length) await submit(values);
          },
        };
      },
    },
    "@/components/ui/Modal": { Modal: ({ children }) => children },
    "@/components/ui/Select": { Select: () => null },
    "@/features/equipo/hooks/useCreateUser": { useCreateUser },
    "@/features/equipo/hooks/useRoles": {
      useRoles: () => ({ roles, options: roles.map(({ id, name }) => ({ value: id, label: name })) }),
    },
  });

  function view() {
    stateIndex = 0;
    return AgregarPersonaModal({
      isOpen: true,
      onClose: () => { closed++; },
      onSuccess: (value) => { result = value; },
    });
  }

  return {
    async submit() { await view().props.children.props.onSubmit(); },
    markup() { return renderToStaticMarkup(view()); },
    get result() { return result; },
    get closed() { return closed; },
    draft,
  };
}

for (const role of roles) {
  test(`alta de ${role.name} envía el username normalizado y los permisos del rol`, async (context) => {
    const fetchMock = context.mock.method(globalThis, "fetch", async () =>
      Response.json(mockSuccess, { status: 201 }));
    const form = renderForm(role);
    await form.submit();

    assert.equal(fetchMock.mock.callCount(), 1);
    const [url, request] = fetchMock.mock.calls[0].arguments;
    assert.equal(url, "/api/users");
    assert.equal(request.method, "POST");
    assert.deepEqual(JSON.parse(request.body), {
      firstName: "Camila",
      lastName: "Reyes",
      username: "camila.reyes_1",
      email: "camila.reyes@gmail.com",
      phone: "7123-4567",
      roleIds: [role.id],
      ...(role.name === "EMPLEADO" ? { modulePermissions: ["purchases", "inventory"] } : {}),
    });
    assert.deepEqual(form.result, {
      username: "camila.reyes_1", email: "camila.reyes@gmail.com", temporaryPassword,
    });
    assert.equal(form.closed, 1);
  });
}

test("un username vacío, corto, largo o con caracteres inválidos bloquea el alta", async (context) => {
  const fetchMock = context.mock.method(globalThis, "fetch", async () => {
    throw new Error("El formulario de prueba no debe enviar esta solicitud.");
  });
  assert.equal(agregarPersonaSchema.shape.username.parse(" Ab-._9 "), "ab-._9");
  assert.equal(agregarPersonaSchema.shape.username.safeParse("a".repeat(50)).success, true);
  for (const [username, message] of [
    [" ", /El nombre de usuario es obligatorio/],
    ["ab", /al menos 3 caracteres/],
    ["a".repeat(51), /no puede superar los 50 caracteres/],
    ["ana@equipo", /Usa solo letras, números, puntos, guiones y guiones bajos/],
  ]) {
    const form = renderForm(roles[0], { username });
    assert.match(form.markup(), message);
    assert.match(form.markup(), /<button[^>]+type="submit"[^>]+disabled/);
    await form.submit();
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("el detalle de username se muestra y el formulario conserva sus datos para reintentar", async (context) => {
  const message = "El nombre de usuario no cumple el formato permitido.";
  const fetchMock = context.mock.method(globalThis, "fetch", async () => Response.json({
    success: false,
    error: { code: "VALIDATION_ERROR", message: "Datos inválidos", details: [
      { field: "username", message, errors: [message] },
    ] },
  }, { status: 400 }));
  const form = renderForm(roles[0]);
  const draft = { ...form.draft };

  await form.submit();
  assert.match(form.markup(), /role="alert"/);
  assert.ok(form.markup().includes(message));
  assert.doesNotMatch(form.markup(), /No fue posible crear el usuario/);
  assert.deepEqual(form.draft, draft);
  assert.equal(form.closed, 0);
  assert.equal(form.result, null);

  await form.submit();
  assert.equal(fetchMock.mock.callCount(), 2);
  const [first, retry] = fetchMock.mock.calls;
  assert.equal(retry.arguments[1].body, first.arguments[1].body);
});

test("el error genérico solo se usa cuando la API no devuelve un mensaje útil", async (context) => {
  const { createUser } = load(`${equipo}/services/createUser.ts`);
  const responses = [
    [{ error: { details: [{ field: "username", errors: ["Formato inválido."] }] } }, "Formato inválido."],
    [{ error: { code: "USERNAME_ALREADY_EXISTS", message: "El nombre de usuario ya está registrado." } },
      "El nombre de usuario ya está registrado."],
    [{ message: "No existe una sesión activa." }, "No existe una sesión activa."],
    [{ error: { details: [{ message: " " }] } }, "No fue posible crear el usuario."],
  ];
  const bodies = responses.map(([body]) => body);
  context.mock.method(globalThis, "fetch", async () => Response.json(bodies.shift(), { status: 400 }));
  for (const [, message] of responses) {
    await assert.rejects(createUser({ username: "camila.reyes_1" }), { message });
  }
});

test("el resultado del alta muestra las credenciales de acceso y permite copiarlas", () => {
  const { UsuarioAgregadoModal } = load(component("UsuarioAgregadoModal"), {
    "@/components/ui/SuccessModal": { SuccessModal: ({ description, children }) =>
      React.createElement("section", null, description, children) },
  });
  const markup = renderToStaticMarkup(React.createElement(UsuarioAgregadoModal, {
    username: "camila.reyes_1",
    email: "camila.reyes@gmail.com",
    temporaryPassword,
    onClose() {},
  }));
  assert.match(markup, /camila\.reyes_1/);
  assert.match(markup, /camila\.reyes@gmail\.com/);
  assert.ok(markup.includes(temporaryPassword));
  assert.match(markup, /Copiar/);
  assert.match(markup, /Se muestra una sola vez/);
  assert.doesNotMatch(markup, /invitación|24 horas/);
});

test("el proxy conserva la respuesta 201 con credenciales sin permitir caché", async (context) => {
  const url = "http://backend.invalid/api/v1";
  const fetchMock = context.mock.method(globalThis, "fetch", async () =>
    Response.json(mockSuccess, { status: 201, headers: { "Cache-Control": "no-store" } }));
  const { POST } = load("app/api/users/route.ts", {
    "@/lib/session": { getAuthToken: async () => "session-test" },
  }, { process: { env: { BACKEND_API_URL: url } } });
  const payload = { username: "camila.reyes_1", modulePermissions: ["purchases", "inventory"] };
  const response = await POST(new Request("http://erp.invalid/api/users", {
    method: "POST", body: JSON.stringify(payload),
  }));
  const [requestedUrl, request] = fetchMock.mock.calls[0].arguments;
  assert.equal(requestedUrl, `${url}/users`);
  assert.deepEqual(JSON.parse(request.body), payload);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), mockSuccess);
});
